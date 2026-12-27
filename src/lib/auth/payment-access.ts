import type { createAdminClient } from '@/lib/supabase/admin'

type AdminClient = ReturnType<typeof createAdminClient>

// Plataforma de pagamento das inscrições (chaves que recebem o dinheiro da
// base). Decisão do usuário (2026-12-27): só secretaria, administrador, líder
// da base e superadmin, e o líder define em Configurações quem realmente
// entra (migration 207). O DH não entra pelo papel; só se o líder liberar a
// pessoa ou se ele acumular a secretaria.

export type PaymentAccessRules = { allowSecretaria: boolean; allowAdminBase: boolean; userIds: string[] }

/** Líder da base e superadmin nunca ficam de fora: são eles que definem a regra. */
const ALWAYS = ['superadmin', 'lider_base']

export async function getPaymentAccessRules(db: AdminClient, orgId: string): Promise<PaymentAccessRules> {
  const { data, error } = await db.from('payment_settings_access')
    .select('allow_secretaria, allow_admin_base, user_ids').eq('organization_id', orgId).maybeSingle()
  // Na dúvida, fecha: sem conseguir ler a regra, ficam só líder e superadmin.
  if (error) {
    console.error('[payment-access]', error.message)
    return { allowSecretaria: false, allowAdminBase: false, userIds: [] }
  }
  return {
    allowSecretaria: data?.allow_secretaria ?? true,
    allowAdminBase: data?.allow_admin_base ?? true,
    userIds: (data?.user_ids as string[] | null) ?? [],
  }
}

/** `role` e `allRoles` vêm de getCurrentOrganizationRole. */
export async function canManagePayments(db: AdminClient, ctx: { userId: string; orgId: string; role: string; allRoles: string[] }): Promise<boolean> {
  // Papel vazio = sem vínculo ativo com esta base, mesmo que já tenha sido liberado.
  if (!ctx.role) return false
  if (ALWAYS.includes(ctx.role)) return true
  const rules = await getPaymentAccessRules(db, ctx.orgId)
  return (rules.allowSecretaria && ctx.allRoles.includes('secretaria'))
    || (rules.allowAdminBase && ctx.allRoles.includes('admin_base'))
    || rules.userIds.includes(ctx.userId)
}
