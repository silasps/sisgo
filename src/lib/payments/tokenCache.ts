import crypto from 'node:crypto'

// Token OAuth (Efí e PayPal) guardado na memória do servidor: a tela de
// pagamento consulta a cada 5 s e não precisa de um token novo por consulta.
const cache = new Map<string, { token: string; until: number }>()

export async function cachedToken(parts: string[], fetchToken: () => Promise<{ token: string; expiresIn: number }>): Promise<string> {
  const key = crypto.createHash('sha256').update(parts.join('\n')).digest('hex')
  const hit = cache.get(key)
  if (hit && hit.until > Date.now()) return hit.token
  const { token, expiresIn } = await fetchToken()
  cache.set(key, { token, until: Date.now() + Math.max(0, expiresIn - 120) * 1000 })
  return token
}
