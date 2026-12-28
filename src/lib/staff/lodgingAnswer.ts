// "Você vai precisar de hospedagem na base?" (seção 6 do formulário de obreiro).
export const LODGING_ANSWERS = [
  { value: 'sim', label: 'Sim, precisa de hospedagem na base' },
  { value: 'nao', label: 'Não, vai morar em outro lugar' },
  { value: 'nao_sei', label: 'Ainda não sabe' },
]

/**
 * Quem respondeu que não vai se hospedar já entra na análise com a etapa de
 * hospedagem resolvida (mesmo registro do botão do DH, que pode reverter).
 */
export function lodgingSkipReason(s6: Record<string, unknown> | null | undefined): string | null {
  if (s6?.hospedagem_base !== 'nao') return null
  const onde = typeof s6.hospedagem_onde === 'string' ? s6.hospedagem_onde.trim() : ''
  return `Resposta da pessoa no formulário: não vai se hospedar na base.${onde ? ` Onde vai morar: ${onde}` : ''}`
}
