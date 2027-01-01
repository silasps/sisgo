// Quem responde a recomendação do pastor/amigo numa candidatura de obreiro.
// O pedido "pastor" é um só, e o candidato escolhe na seção 4 (referencia_por)
// quem responde: o pastor ou a liderança da escola/projeto mais recente, com o
// contato da seção 5. Se o DH trocar a pessoa, a troca fica à parte, em
// form_data.referencias[tipo], sem apagar a resposta do candidato.

/** Situações em que o DH ainda pode pedir a recomendação ou trocar quem responde. */
export const REFERENCE_OPEN_STATUSES = ['rascunho', 'enviado', 'pendente', 'em_analise']

export type StaffReferenceType = 'pastor' | 'amigo'

export type ReferenceSwap = { nome: string; email: string; telefone: string; por_nome: string | null; em: string }

export type ReferenceContact = {
  nome: string
  email: string
  telefone: string
  /** Papel da pessoa, quando foi o candidato quem escolheu (ex.: liderança da última escola). */
  origem: string | null
  swap: { byName: string | null; at: string; originalName: string } | null
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** O candidato escolheu a liderança recente, e não o pastor, para responder? */
export function choseRecentLeader(formData: unknown): boolean {
  return ((formData ?? {}) as { s4?: Record<string, unknown> }).s4?.referencia_por === 'lider'
}

export function getReferenceContact(formData: unknown, tipo: StaffReferenceType): ReferenceContact {
  const fd = (formData ?? {}) as { s4?: Record<string, unknown>; referencias?: Partial<Record<StaffReferenceType, ReferenceSwap>> }
  const leaderChosen = tipo === 'pastor' && choseRecentLeader(formData)
  const leader = leaderChosen ? getRecentLeader(formData) : null
  const original = leaderChosen
    ? { nome: leader?.nome ?? '', email: leader?.email ?? '', telefone: leader?.telefone ?? '', origem: leader?.origem ?? 'liderança recente' }
    : {
      nome: text(fd.s4?.[`${tipo}_nome`]),
      email: text(fd.s4?.[`${tipo}_email`]),
      telefone: text(fd.s4?.[`${tipo}_telefone`]),
      origem: tipo === 'pastor' && fd.s4?.referencia_por === 'pastor' ? 'pastor' : null,
    }
  const swap = fd.referencias?.[tipo]
  if (!swap) return { ...original, swap: null }
  return {
    nome: text(swap.nome), email: text(swap.email), telefone: text(swap.telefone), origem: null,
    swap: { byName: swap.por_nome ?? null, at: swap.em, originalName: original.nome },
  }
}

export type LeaderSuggestion = { nome: string; email: string; telefone: string; origem: string }

/** Liderança da última escola/projeto (seção 5), para usar no lugar do pastor. */
export function getRecentLeader(formData: unknown): LeaderSuggestion | null {
  const s5 = ((formData ?? {}) as { s5?: Record<string, unknown> }).s5
  const prefix = s5?.experiencia_recente_tipo === 'escola' ? 'escola' : s5?.experiencia_recente_tipo === 'missao' ? 'missao' : null
  if (!s5 || !prefix) return null
  const nome = text(s5[`${prefix}_lider_nome`])
  if (!nome) return null
  return {
    nome, email: text(s5[`${prefix}_lider_email`]), telefone: text(s5[`${prefix}_lider_tel`]),
    origem: prefix === 'escola' ? 'liderança da última escola' : 'liderança do último projeto',
  }
}

/** Atalho do DH ao trocar quem responde: a pessoa que o candidato não escolheu. */
export function getOtherLeader(formData: unknown): LeaderSuggestion | null {
  if (!choseRecentLeader(formData)) return getRecentLeader(formData)
  const s4 = ((formData ?? {}) as { s4?: Record<string, unknown> }).s4
  const nome = text(s4?.pastor_nome)
  return nome ? { nome, email: text(s4?.pastor_email), telefone: text(s4?.pastor_telefone), origem: 'pastor' } : null
}

/** O que a seção 5 pode mudar na 4, para ninguém precisar voltar. */
export const REFERENCE_CHOICE_FIELDS = ['referencia_por', 'pastor_email']

/**
 * Respostas de uma seção entram no form_data. A seção 5 repete a escolha de
 * quem responde (e pede o e-mail do pastor, se faltar): isso é guardado na 4,
 * o único lugar de onde a escolha é lida.
 */
export function withSection<T extends Record<string, unknown>>(formData: T, section: number, data: Record<string, unknown>): T {
  if (section !== 5) return { ...formData, [`s${section}`]: data }
  const { referencia_por, pastor_email, pastor_telefone, pastor_telefone_country, ...s5 } = data
  const moved = Object.fromEntries(Object.entries({
    referencia_por, pastor_email, ...(text(pastor_telefone) ? { pastor_telefone, pastor_telefone_country } : {}),
  }).filter(([, v]) => text(v)))
  if (Object.keys(moved).length === 0) return { ...formData, s5 }
  return { ...formData, s4: { ...(formData.s4 as Record<string, unknown> | undefined), ...moved }, s5 }
}
