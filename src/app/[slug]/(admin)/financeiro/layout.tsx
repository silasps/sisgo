import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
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
  const { role, accumulatedRoles, extraRoles } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!userHasAnyRole([role, ...accumulatedRoles, ...extraRoles], GENERAL_FINANCE_ROLES)) notFound()
  return (
    <>
      <Header title="Financeiro" trail={[]} />
      <WorkspaceTabBar tabs={financeiroTabs(slug)} />
      {children}
    </>
  )
}
