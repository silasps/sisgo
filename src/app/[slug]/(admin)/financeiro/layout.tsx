import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { canManagePayments } from '@/lib/auth/payment-access'
import { Header } from '@/components/layout/Header'
import { WorkspaceTabBar } from '@/components/layout/WorkspaceTabBar'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { userHasAnyRole, GENERAL_FINANCE_ROLES } from '@/lib/auth/permissions'
import { financeiroTabs } from '@/lib/areaTabs'

type Props = { children: React.ReactNode; params: Promise<{ slug: string }> }

// Financeiro como área com abas (lib/areaTabs): visão geral, cobranças, contas, relatórios, tabela de valores e, por último, as configurações.
// Confere o acesso com a mesma regra das telas (papel + acumulados): sem
// isso, quem não tem acesso via o topo e as abas acima do "não encontrada".
export default async function FinanceiroLayout({ children, params }: Props) {
  const { slug } = await params
  const supabase = await createClient()
  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('organizations').select('id').eq('slug', slug).single(),
  ])
  if (!user || !org) notFound()
  const { role, allRoles, accumulatedRoles, extraRoles } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const seesFinance = userHasAnyRole([role, ...accumulatedRoles, ...extraRoles], GENERAL_FINANCE_ROLES)
  const managesPayments = await canManagePayments(createAdminClient(), { userId: user.id, orgId: org.id, role, allRoles })
  if (!seesFinance && !managesPayments) notFound()
  // Liberado pelo líder só para os recebimentos: vê a aba dele, não o resto do Financeiro.
  const tabs = financeiroTabs(slug, managesPayments).filter(t => seesFinance || t.icon === 'repasses')
  return (
    <>
      <Header title="Financeiro" trail={[]} />
      <WorkspaceTabBar tabs={tabs} />
      {children}
    </>
  )
}
