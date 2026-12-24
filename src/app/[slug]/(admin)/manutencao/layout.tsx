import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { Header } from '@/components/layout/Header'
import { WorkspaceTabBar } from '@/components/layout/WorkspaceTabBar'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { userHasAnyRole, MANUTENCAO_ROLES } from '@/lib/auth/permissions'
import { solicitacoesTabs } from '@/lib/areaTabs'

type Props = { children: React.ReactNode; params: Promise<{ slug: string }> }

// Solicitações como área com abas (lib/areaTabs). A central atende vários
// setores (hospitalidade, manutenção, secretaria, DH) — por isso o nome é
// "Solicitações", o mesmo do menu; o estoque é aba só de quem é da manutenção.
export default async function SolicitacoesLayout({ children, params }: Props) {
  const { slug } = await params
  const supabase = await createClient()
  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('organizations').select('id').eq('slug', slug).single(),
  ])
  if (!user || !org) notFound()
  const { allRoles } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const tabs = solicitacoesTabs(slug, userHasAnyRole(allRoles, MANUTENCAO_ROLES))
  return (
    <>
      <Header title="Solicitações" trail={[]} />
      {tabs.length > 1 && <WorkspaceTabBar tabs={tabs} />}
      {children}
    </>
  )
}
