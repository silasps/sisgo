// Quem responde a recomendação do pastor na inscrição de aluno. O pedido
// "pastor" é um só: o candidato escolhe na seção 8 (referencia_por) entre o
// pastor e a liderança de uma escola/projeto anterior, com o contato da lista
// da seção 10, e pode mudar a escolha na própria seção 10.
// Sem escolha gravada (inscrição de antes desta pergunta), quem responde é o pastor.

type Section = Record<string, unknown>
type FormData = { s8?: Section; s10?: Section } | null | undefined

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
// Telefone vazio pode chegar só com o código do país ("+55").
const phone = (v: unknown) => (text(v).replace(/\D/g, '').length > 4 ? text(v) : '')

/** Campos de que a escolha depende: a escola que esconder algum pede só o pastor. */
const LEADER_FIELDS = [
  's8.oculto', 's8.pastor_bloco', 's10.oculto', 's10.teve_historico',
  's10.hist_qual', 's10.hist_lider_nome', 's10.hist_lider_email', 's10.hist_lider_tel',
]

export function canChooseLeader(hidden: Set<string>): boolean {
  return !LEADER_FIELDS.some(f => hidden.has(f))
}

/** O candidato escolheu a liderança de uma escola/projeto, e não o pastor? */
export function choseStudentLeader(formData: unknown): boolean {
  return (formData as FormData)?.s8?.referencia_por === 'lider'
}

type HistoryRow = { qual?: unknown; lider_nome?: unknown; lider_email?: unknown; lider_tel?: unknown; recomenda?: unknown }

/** A experiência (lista da seção 10) cujo líder responde: a marcada, ou a primeira. */
function leaderRow(s10: Section | undefined): HistoryRow | null {
  if (s10?.teve_historico !== 'sim') return null
  try {
    const rows = JSON.parse(text(s10.hist_lista) || '[]')
    if (!Array.isArray(rows)) return null
    return rows.find((r: HistoryRow | null) => r?.recomenda === true) ?? rows[0] ?? null
  } catch {
    return null
  }
}

/** O que falta na seção 10 para o líder escolhido poder ser procurado. */
export function missingLeaderContact(formData: unknown): string[] {
  const s10 = (formData as FormData)?.s10
  if (!text(s10?.teve_historico)) return ['teve_historico']
  const row = leaderRow(s10)
  if (!row || !text(row.qual)) return ['hist_qual']
  if (!text(row.lider_nome)) return ['hist_lider_nome']
  return text(row.lider_email) || phone(row.lider_tel) ? [] : ['hist_lider_email']
}

export type StudentReferenceContact = { papel: string; nome: string; email: string; telefone: string }

/** Quem deve receber o link da recomendação do pastor/líder. */
export function getStudentReference(formData: unknown): StudentReferenceContact {
  const fd = formData as FormData
  if (choseStudentLeader(formData)) {
    const row = leaderRow(fd?.s10)
    const qual = text(row?.qual)
    return {
      papel: qual ? `liderança de ${qual}` : 'liderança da última escola ou projeto',
      nome: text(row?.lider_nome), email: text(row?.lider_email), telefone: phone(row?.lider_tel),
    }
  }
  return { papel: 'pastor', nome: text(fd?.s8?.pastor_nome), email: text(fd?.s8?.pastor_email), telefone: phone(fd?.s8?.pastor_telefone) }
}

/** O que a seção 10 pode mudar na 8. */
export const STUDENT_CHOICE_FIELDS = ['pastor_email']

/**
 * Respostas de uma seção entram no form_data. A seção 10 repete a escolha (e
 * pede o contato do pastor, se faltar): isso é guardado na 8, o único lugar de
 * onde a escolha é lida.
 */
export function withStudentSection<T extends Record<string, unknown>>(formData: T, section: number, data: Section): T {
  if (section !== 10) return { ...formData, [`s${section}`]: data }
  const { referencia_por, pastor_email, pastor_telefone, pastor_telefone_country, ...s10 } = data
  const moved = Object.fromEntries(Object.entries({
    referencia_por, pastor_email, ...(phone(pastor_telefone) ? { pastor_telefone, pastor_telefone_country } : {}),
  }).filter(([, v]) => text(v)))
  if (Object.keys(moved).length === 0) return { ...formData, s10 }
  return { ...formData, s8: { ...(formData.s8 as Section | undefined), ...moved }, s10 }
}
