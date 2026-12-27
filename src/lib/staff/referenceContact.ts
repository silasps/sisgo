// Quem responde a recomendação do pastor/amigo numa candidatura de obreiro.
// Parte do que o candidato informou na seção 4; se o DH trocar a pessoa (ex.:
// a liderança da última escola no lugar do pastor), a troca fica à parte, em
// form_data.referencias[tipo], sem apagar a resposta do candidato.

/** Situações em que o DH ainda pode pedir a recomendação ou trocar quem responde. */
export const REFERENCE_OPEN_STATUSES = ['rascunho', 'enviado', 'pendente', 'em_analise']

export type StaffReferenceType = 'pastor' | 'amigo'

export type ReferenceSwap = { nome: string; email: string; telefone: string; por_nome: string | null; em: string }

export type ReferenceContact = {
  nome: string
  email: string
  telefone: string
  swap: { byName: string | null; at: string; originalName: string } | null
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export function getReferenceContact(formData: unknown, tipo: StaffReferenceType): ReferenceContact {
  const fd = (formData ?? {}) as { s4?: Record<string, unknown>; referencias?: Partial<Record<StaffReferenceType, ReferenceSwap>> }
  const original = {
    nome: text(fd.s4?.[`${tipo}_nome`]),
    email: text(fd.s4?.[`${tipo}_email`]),
    telefone: text(fd.s4?.[`${tipo}_telefone`]),
  }
  const swap = fd.referencias?.[tipo]
  if (!swap) return { ...original, swap: null }
  return {
    nome: text(swap.nome), email: text(swap.email), telefone: text(swap.telefone),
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
