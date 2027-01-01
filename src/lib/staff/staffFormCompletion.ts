// O que falta no formulário de obreiro, seção por seção. É a mesma regra dos
// campos com * da tela (FormularioObreiro), conferida no servidor: ninguém
// avança nem envia com seção incompleta, e o DH vê o que falta.
// Mudou um campo obrigatório na tela, mude aqui também.

import { choseRecentLeader } from '@/lib/staff/referenceContact'

export type CompletionContext = {
  /** Já serve e só atualiza o cadastro: algumas perguntas não aparecem. */
  isUpdatingExisting: boolean
  friendRequired: boolean
  /** A pessoa escolhe quem responde (pastor ou liderança recente) e dá o e-mail. Falso se o DH já trocou ou pulou. */
  leaderReferenceRequired: boolean
}

type Section = Record<string, unknown>
type FormData = Record<string, unknown>

export const FORM_SECTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

const asSection = (v: unknown): Section | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Section) : null)
const filled = (v: unknown) => typeof v === 'string' && v.trim() !== ''

function listHas(raw: unknown, key: string): boolean {
  if (!filled(raw)) return false
  try {
    const rows = JSON.parse(raw as string)
    return Array.isArray(rows) && rows.length > 0 && filled(rows[0]?.[key])
  } catch {
    return true // texto livre de antes da lista existir
  }
}

function isMinor(birth: unknown): boolean {
  if (!filled(birth)) return false
  const [y, m, d] = String(birth).split('-').map(Number)
  if (!y || !m || !d) return false
  const now = new Date()
  let age = now.getFullYear() - y
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--
  return age >= 0 && age < 18
}

/** Contexto da candidatura: o que o DH já resolveu deixa de ser cobrado da pessoa. */
export function completionContext(input: {
  isUpdatingExisting: boolean
  orgRequiresFriend: boolean
  formData: unknown
  pastorSkipped: boolean
  amigoSkipped: boolean
}): CompletionContext {
  const swaps = asSection(asSection(input.formData)?.referencias)
  return {
    isUpdatingExisting: input.isUpdatingExisting,
    friendRequired: input.orgRequiresFriend && !input.isUpdatingExisting && !input.amigoSkipped && !swaps?.amigo,
    leaderReferenceRequired: !input.isUpdatingExisting && !input.pastorSkipped && !swaps?.pastor,
  }
}

/** Campos obrigatórios em branco numa seção (nomes dos campos do formulário). */
export function missingFields(section: number, formData: unknown, ctx: CompletionContext): string[] {
  const fd: FormData = asSection(formData) ?? {}
  const s = asSection(fd[`s${section}`]) ?? {}
  const s2 = asSection(fd.s2) ?? {}
  const s3 = asSection(fd.s3) ?? {}
  const readm = asSection(asSection(fd.prefill)?.readmissao)
  const need: string[] = []
  const req = (...names: string[]) => { for (const n of names) if (!filled(s[n])) need.push(n) }
  // Arquivo já enviado em qualquer seção vale (a tela procura do mesmo jeito).
  const hasDoc = (name: string) => Object.values(fd).some(v => !!asSection(asSection(v)?.[name])?.path)
  const doc = (name: string) => { if (!hasDoc(name)) need.push(name) }
  const foreigner = s2.is_brasileiro === 'nao'

  switch (section) {
    case 1:
      req('email')
      break
    case 2:
      req('nome', 'sexo', 'data_nascimento', 'estado_civil', 'is_brasileiro', 'escolaridade')
      if (!listHas(s.idiomas, 'idioma') && !['idioma_portugues', 'idioma_ingles', 'idioma_espanhol', 'outro_idioma'].some(k => filled(s[k]))) need.push('idiomas')
      if (foreigner) req('nacionalidade', 'passaporte', 'paises_residencia')
      else {
        req('cpf')
        if (s.nome_mae_nao_consta !== 'sim') req('nome_mae')
      }
      req('cidade', 'estado', 'pais', 'emergencia_nome', 'emergencia_parentesco', 'emergencia_telefone')
      if (readm) req('readm_endereco_revisado')
      break
    case 3:
      if ((s.estado_civil_atual ?? s2.estado_civil) === 'casado') req('conjuge_nome')
      if (s.tem_filhos === 'sim' && !listHas(s.filhos_dados, 'nome')) need.push('filhos_dados')
      break
    case 4:
      req('igreja_nome', 'igreja_cidade', 'tempo_igreja', 'pastor_nome')
      if (ctx.leaderReferenceRequired) {
        req('referencia_por')
        if (!choseRecentLeader(fd)) req('pastor_email')
      }
      req('conversou_pastor', 'igreja_ciente')
      if (ctx.friendRequired) req('amigo_nome', 'amigo_email')
      break
    case 5:
      req('experiencia_recente_tipo')
      if (s.experiencia_recente_tipo === 'escola') req('escola_nome', 'escola_lider_nome', 'escola_lider_tel')
      if (s.experiencia_recente_tipo === 'missao') req('missao_descricao', 'missao_organizacao', 'missao_lider_nome', 'missao_lider_tel')
      // Escolheu a liderança recente para responder: sem escola/projeto, a escolha
      // tem que ser refeita (a própria seção 5 passa para o pastor).
      if (ctx.leaderReferenceRequired && choseRecentLeader(fd)) {
        if (s.experiencia_recente_tipo === 'escola') req('escola_lider_email')
        else if (s.experiencia_recente_tipo === 'missao') req('missao_lider_email')
        else if (filled(s.experiencia_recente_tipo)) need.push('referencia_por')
      }
      break
    case 6:
      req('modalidade_servico')
      if (s.modalidade_servico === 'temporario') req('data_inicio', 'data_fim')
      else req('tempo_servico')
      if (!ctx.isUpdatingExisting) req('hospedagem_base')
      req('motivacao')
      if (s.sem_projeto !== 'sim') req('projeto_comunidade')
      break
    case 7:
      for (const [q, detail] of [
        ['problema_saude', 'problema_saude_descricao'], ['limitacao_fisica', 'limitacao_fisica_descricao'],
        ['remedio_controlado', 'remedio_controlado_descricao'], ['tem_alergia', 'alergia_descricao'],
      ]) {
        req(q)
        if (s[q] === 'sim') req(detail)
      }
      break
    case 8:
      req('pendencia_judicial')
      if (s.pendencia_judicial === 'sim') req('pendencia_judicial_descricao')
      req('decl_sem_condenacao_menor', 'decl_compromisso', 'decl_verdadeiro')
      break
    case 9:
      req('tem_apoio_financeiro')
      if (s.tem_apoio_financeiro === 'sim' || s.tem_apoio_financeiro === 'parcialmente') req('apoio_financeiro_descricao')
      req('situacao_financeira')
      break
    case 10: {
      const minor = isMinor(s2.data_nascimento)
      if (minor) req('responsavel_nome', 'responsavel_email', 'responsavel_telefone')
      doc('doc_foto')
      if (foreigner) doc('doc_passaporte')
      else {
        if (!(hasDoc('doc_rg_frente') && hasDoc('doc_rg_verso')) && !hasDoc('doc_cnh')) need.push('doc_rg_frente')
        if (filled(s2.passaporte)) doc('doc_passaporte')
        if (s.antecedentes_pf_ajuda === 'sim') req('antecedentes_pf_ajuda_motivo')
        else doc('doc_antecedentes_pf')
      }
      if ((s2.estado_civil ?? s3.estado_civil_atual) === 'casado' && !filled(s.certidao_casamento_skip_reason)) doc('doc_certidao_casamento')
      if (Array.isArray(readm?.documentos) && readm.documentos.length > 0) req('readm_documentos_revisados')
      req('aceite_lgpd', 'aceite_historico_instituicoes')
      if (!minor) req('maior_18')
      req('decl_ciencia_verificacao')
      break
    }
  }
  return need
}

export type IncompleteSection = { section: number; started: boolean; missing: string[] }

/** Seções por concluir, na ordem. Seção nunca salva conta, mesmo sem campo obrigatório. */
export function incompleteSections(formData: unknown, ctx: CompletionContext): IncompleteSection[] {
  const fd = asSection(formData) ?? {}
  return FORM_SECTIONS.flatMap(section => {
    const started = !!asSection(fd[`s${section}`])
    const missing = missingFields(section, fd, ctx)
    return started && missing.length === 0 ? [] : [{ section, started, missing }]
  })
}
