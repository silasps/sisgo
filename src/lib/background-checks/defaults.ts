import type { SupabaseClient } from '@supabase/supabase-js'

export type SeededBackgroundCheck = {
  id: string
  check_type: string
  country: string | null
  status: string
  issued_at: string | null
  expires_at: string | null
  notes: string | null
  flagged_concern: boolean
}

/** Checklist padrão de verificação de antecedentes — varia por nacionalidade. */
export function defaultBackgroundCheckTypes(isBrasileiro: boolean): string[] {
  return isBrasileiro
    ? ['pf_federal', 'ssp_estadual', 'autodeclaracao_conduta', 'referencia_conduta_menores']
    : ['police_clearance_estrangeiro', 'autodeclaracao_conduta', 'referencia_conduta_menores']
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

  const rows = defaultBackgroundCheckTypes(isBrasileiro).map(check_type => {
    // "Autodeclaração de conduta" já foi respondida pelo próprio candidato no
    // formulário (checkbox obrigatório decl_sem_condenacao_menor, seção 8) —
    // não faz sentido o DH preencher de novo, então já entra aprovada.
    const autodeclarada = check_type === 'autodeclaracao_conduta'
    return {
      organization_id: app.organization_id,
      staff_application_id: app.id,
      person_id: app.person_id,
      check_type,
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
  return (data ?? []) as SeededBackgroundCheck[]
}
