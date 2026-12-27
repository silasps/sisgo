// Resposta de múltipla escolha é gravada como código ("superior_incompleto").
// Na leitura mostra o nome da opção; código que não está mais na lista vira
// texto comum em vez de aparecer com "_". Texto livre (campo sem opções) não
// é mexido: um e-mail ou usuário de rede social pode ter "_" de verdade.
export function answerLabel(value: unknown, options?: { value: string; label: string }[]): unknown {
  if (!options || typeof value !== 'string') return value
  const v = value.trim()
  const option = options.find(o => o.value === v)
  if (option) return option.label
  return humanizeCode(v)
}

export function humanizeCode(value: string): string {
  if (!/^[a-z0-9]+(_[a-z0-9]+)*$/.test(value)) return value
  const text = value.replace(/_/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
