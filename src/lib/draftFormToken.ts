import { createAdminClient } from '@/lib/supabase/admin'

type Admin = ReturnType<typeof createAdminClient>

const TOKEN_DAYS = 30
const RENEW_WHEN_DAYS_LEFT = 7

/**
 * Ficha em rascunho (import em massa / cadastro em etapas) tem o link do
 * formulário vencendo em 30 dias. Quem está sendo mandado pra ela AGORA (o
 * dono logado clicando em "Concluir cadastro", a gestão copiando o link pra
 * reenviar) não pode cair em "link expirado": se venceu ou falta pouco,
 * ganha mais 30 dias. O link solto antigo continua vencendo normalmente.
 */
export async function renewDraftFormTokens(
  db: Admin,
  table: 'staff_applications' | 'school_applications',
  rows: { id: string; token_expires_at: string | null }[],
): Promise<void> {
  const threshold = Date.now() + RENEW_WHEN_DAYS_LEFT * 86_400_000
  const stale = rows.filter(r => !r.token_expires_at || new Date(r.token_expires_at).getTime() < threshold).map(r => r.id)
  if (stale.length === 0) return
  const expiresAt = new Date(Date.now() + TOKEN_DAYS * 86_400_000).toISOString()
  await db.from(table).update({ token_expires_at: expiresAt }).in('id', stale).eq('status', 'rascunho')
}
