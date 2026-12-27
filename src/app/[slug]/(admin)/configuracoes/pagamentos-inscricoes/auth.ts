import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canManagePayments } from '@/lib/auth/payment-access'
import { isManagementRole, userHasAnyRole, GENERAL_FINANCE_ROLES } from '@/lib/auth/permissions'

/** Só quem o líder da base liberou vê e muda a plataforma de pagamento (lib/auth/payment-access.ts). */
export async function requirePaymentManager(slug: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) return null
  const { role, allRoles } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!(await canManagePayments(db, { userId: user.id, orgId: org.id, role, allRoles }))) return null
  // "Voltar" leva para onde a pessoa tem acesso: Configurações, Financeiro ou o Início.
  const back = isManagementRole(role)
    ? { href: `/${slug}/configuracoes`, label: 'Configurações' }
    : userHasAnyRole(allRoles, GENERAL_FINANCE_ROLES)
      ? { href: `/${slug}/financeiro/configuracoes-pagamento`, label: 'Financeiro' }
      : { href: `/${slug}/dashboard`, label: 'Início' }
  return { db, orgId: org.id as string, userId: user.id, back }
}
