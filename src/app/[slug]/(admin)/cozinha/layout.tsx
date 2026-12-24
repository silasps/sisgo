import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { Header } from '@/components/layout/Header'
import { WorkspaceTabBar } from '@/components/layout/WorkspaceTabBar'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { userHasAnyRole, KITCHEN_ROLES } from '@/lib/auth/permissions'
import { cozinhaTabs } from '@/lib/areaTabs'

type Props = { children: React.ReactNode; params: Promise<{ slug: string }> }

// Cozinha como área com abas (lib/areaTabs): Refeições · Estoque · Receitas.
// Confere o acesso com a mesma regra das telas (papel + acumulados): sem
// isso, quem não tem acesso via o topo e as abas acima do "não encontrada".
export default async function CozinhaLayout({ children, params }: Props) {
  const { slug } = await params
  const supabase = await createClient()
  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('organizations').select('id').eq('slug', slug).single(),
  ])
  if (!user || !org) notFound()
  const { role, accumulatedRoles, extraRoles } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!userHasAnyRole([role, ...accumulatedRoles, ...extraRoles], KITCHEN_ROLES)) notFound()
  return (
    <>
      <Header title="Cozinha" trail={[]} />
      <WorkspaceTabBar tabs={cozinhaTabs(slug)} />
      {children}
    </>
  )
}
