// Senha padrão previsível pro primeiro acesso: primeiro nome (minúsculo,
// sem acento) + "123" — ex. "Silas Pereira" -> "silas123". Não precisa ser
// forte porque o primeiro login força a troca (ver `must_change_password`).
export function generateDefaultPassword(fullName: string): string {
  const firstName = fullName.trim().split(/\s+/)[0] ?? ''
  const normalized = firstName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase()
  return `${normalized || 'pessoa'}123`
}

// Senha automática do obreiro aprovado (finalizarObreiroCore): primeiro nome
// + 3 dígitos aleatórios — ex. "andre482". Fácil de mandar por WhatsApp e,
// diferente do "nome123", não dá pra adivinhar; o primeiro login força a
// troca (must_change_password).
export function generateFirstAccessPassword(fullName: string): string {
  const base = generateDefaultPassword(fullName).replace(/123$/, '')
  const digits = 100 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900)
  return `${base}${digits}`
}
