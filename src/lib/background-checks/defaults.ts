import type { SupabaseClient } from '@supabase/supabase-js'
import { extractPfCertidaoFromStorage, shouldReadPfCode, certidaoUpdateFields } from './certidaoCode'

export type SeededBackgroundCheck = {
  id: string
  check_type: string
  country: string | null
  status: string
  issued_at: string | null
  expires_at: string | null
  notes: string | null
  flagged_concern: boolean
  document_path?: string | null
}

/** "Estados Unidos, Alemanha" → ['Estados Unidos', 'Alemanha'], sem repetidos. */
export function parseCountriesLived(raw: string | null | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of (raw ?? '').split(/[,;\n]/)) {
    const name = part.trim()
    const key = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    if (!name || seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  return out
}

function isBrazil(country: string): boolean {
  const k = country.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return k === 'brasil' || k === 'brazil'
}

/** Checklist padrão de verificação de antecedentes — varia por nacionalidade. */
export function defaultBackgroundCheckTypes(isBrasileiro: boolean): string[] {
  return isBrasileiro
    // Decisões de 25/12/2026: sem a certidão estadual (SSP/Polícia Civil), a da
    // PF basta; sem a checagem de referência de conduta com menores. A
    // consulta de mandados (BNMP) fica porque mostra mandado de prisão em
    // aberto, que a certidão da PF não mostra.
    ? ['pf_federal', 'bnmp_mandados', 'autodeclaracao_conduta']
    : ['police_clearance_estrangeiro', 'autodeclaracao_conduta']
}

/**
 * Cria a checklist padrão de antecedentes da candidatura, se ela ainda não
 * tiver nenhuma verificação. Devolve as verificações criadas (vazio se já
 * existia alguma).
 *
 * Todas as linhas vão com as MESMAS colunas: num insert em lote, o PostgREST
 * preenche com NULL a coluna que falta em alguma linha — `status` NULL viola
 * o NOT NULL e o lote inteiro era recusado em silêncio (candidaturas enviadas
 * a partir de out/2026 chegaram ao DH sem nenhuma verificação).
 */
export async function seedDefaultBackgroundChecks(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sb: SupabaseClient<any, any, any>,
  app: { id: string; organization_id: string; person_id: string | null; form_data: unknown },
): Promise<SeededBackgroundCheck[]> {
  const { data: existing } = await sb
    .from('background_checks')
    .select('id')
    .eq('staff_application_id', app.id)
    .limit(1)
  if (existing?.length) return []

  const formSections = (app.form_data as Record<string, Record<string, string>> | null) ?? {}
  const isBrasileiro = formSections.s2?.is_brasileiro !== 'nao'
  const today = new Date().toISOString().slice(0, 10)

  // Estrangeiro: uma Police Clearance por país onde morou nos últimos 5 anos
  // (o que o Decreto 9.199/2017 pede para a residência). Se morou no Brasil,
  // a daqui é a certidão da PF. Sem a lista (inscrições antigas), fica uma só,
  // com a nacionalidade.
  const types: { check_type: string; country: string | null }[] = []
  for (const check_type of defaultBackgroundCheckTypes(isBrasileiro)) {
    if (check_type !== 'police_clearance_estrangeiro') {
      types.push({ check_type, country: null })
      continue
    }
    const countries = parseCountriesLived(formSections.s2?.paises_residencia)
    if (countries.length === 0) {
      types.push({ check_type, country: formSections.s2?.nacionalidade?.trim() || null })
      continue
    }
    for (const country of countries) {
      if (isBrazil(country)) {
        // Morou no Brasil: certidão da PF e consulta de mandados (BNMP) daqui.
        types.push({ check_type: 'pf_federal', country: null }, { check_type: 'bnmp_mandados', country: null })
      } else {
        types.push({ check_type, country })
      }
    }
  }

  const rows = types.map(({ check_type, country }) => {
    // "Autodeclaração de conduta" já foi respondida pelo próprio candidato no
    // formulário (checkbox obrigatório decl_sem_condenacao_menor, seção 8) —
    // não faz sentido o DH preencher de novo, então já entra aprovada.
    const autodeclarada = check_type === 'autodeclaracao_conduta'
    return {
      organization_id: app.organization_id,
      staff_application_id: app.id,
      person_id: app.person_id,
      check_type,
      country,
      status: autodeclarada ? 'aprovado' : 'pendente',
      issued_at: autodeclarada ? today : null,
      notes: autodeclarada ? 'Autodeclarado pelo(a) candidato(a) no formulário de inscrição.' : null,
    }
  })

  const { data, error } = await sb
    .from('background_checks')
    .insert(rows)
    .select('id, check_type, country, status, issued_at, expires_at, notes, flagged_concern')
  if (error) {
    console.error('[background-checks] falha ao criar checklist padrão', app.id, error.message)
    throw new Error('Não foi possível criar a lista de verificações.')
  }
  const created = (data ?? []) as SeededBackgroundCheck[]

  // Certidão que a própria pessoa tirou e anexou no formulário (seção 10):
  // entra direto na verificação, em análise, para o DH só conferir e aprovar.
  // O arquivo continua o mesmo do formulário (a verificação só aponta para
  // ele; trocar na verificação não apaga o original, ver
  // enviarCertidaoAntecedentes).
  const s10 = (formSections as unknown as Record<string, Record<string, unknown>>).s10 ?? {}
  const attachments: { key: string; checkType: string; note: string }[] = [
    { key: 'doc_antecedentes_pf', checkType: 'pf_federal', note: 'Atestado enviado pela pessoa no formulário. Confira (Validar certidão) e marque como aprovado.' },
    { key: 'doc_antecedentes_exterior', checkType: 'police_clearance_estrangeiro', note: 'Enviada pela pessoa no formulário (pode reunir mais de um país).' },
  ]
  for (const { key, checkType, note } of attachments) {
    const doc = s10[key] as { path?: string; name?: string; type?: string; size?: number; uploaded_at?: string } | undefined
    const thumb = s10[`${key}_miniatura`] as { path?: string } | undefined
    const row = created.find(c => c.check_type === checkType)
    if (!doc?.path || !row) continue
    // Atestado da PF em PDF: já entra com o número (e a emissão/validade)
    // lidos do arquivo, para o DH só copiar e validar.
    const codeFields = shouldReadPfCode(checkType, doc.type)
      ? certidaoUpdateFields(await extractPfCertidaoFromStorage(sb, doc.path), row)
      : {}
    const { error: attachError } = await sb.from('background_checks').update({
      document_path: doc.path,
      document_thumb_path: thumb?.path ?? null,
      document_name: doc.name ?? null,
      document_mime: doc.type ?? null,
      document_size: doc.size ?? null,
      document_uploaded_at: doc.uploaded_at ?? new Date().toISOString(),
      status: 'em_analise',
      notes: note,
      ...codeFields,
    }).eq('id', row.id)
    if (attachError) {
      console.error('[background-checks] falha ao anexar a certidão do formulário', app.id, attachError.message)
      continue
    }
    Object.assign(row, { status: 'em_analise', notes: note, document_path: doc.path, ...codeFields })
  }

  // Sem o atestado e com pedido de ajuda: o que a pessoa contou fica na
  // observação da verificação da PF (a tela do DH também mostra um aviso).
  const pfRow = created.find(c => c.check_type === 'pf_federal')
  if (pfRow && !pfRow.document_path && s10.antecedentes_pf_ajuda === 'sim') {
    const motivo = typeof s10.antecedentes_pf_ajuda_motivo === 'string' ? s10.antecedentes_pf_ajuda_motivo.trim() : ''
    const note = `A pessoa pediu ajuda do DH para tirar o atestado.${motivo ? ` O que ela contou: ${motivo.slice(0, 500)}` : ''}`
    const { error: noteError } = await sb.from('background_checks').update({ notes: note }).eq('id', pfRow.id)
    if (!noteError) pfRow.notes = note
  }
  return created
}
