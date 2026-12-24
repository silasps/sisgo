import { Header } from '@/components/layout/Header'
import { WorkspaceTabBar } from '@/components/layout/WorkspaceTabBar'
import { redirect, notFound } from 'next/navigation'
import { isManagementRole } from '@/lib/auth/permissions'
import { getOrgAndUser, getWorkspaceRole, getWorkspaceMinistry, getWorkspaceMinistryLink } from './_data'

type Props = {
  children: React.ReactNode
  params: Promise<{ slug: string; id: string }>
}

export default async function MinisterioWorkspaceLayout({ children, params }: Props) {
  const { slug, id } = await params

  const { user, orgId } = await getOrgAndUser(slug)
  if (!user || !orgId) notFound()

  const { role, preview } = await getWorkspaceRole(user.id, orgId)
  const isManagement = isManagementRole(role)
  // Papéis de departamento (hospitalidade, secretaria, cozinha, manutenção) só
  // entram no ministério vinculado à própria função — /ministerios já os
  // redireciona pra cá; sem essa checagem, batiam num notFound() indevido.
  const DEPT_ROLES = ['hospitalidade', 'secretaria', 'cozinha', 'manutencao']
  const isDeptRole = DEPT_ROLES.includes(role)

  const ministry = await getWorkspaceMinistry(orgId, id)
  if (!ministry) notFound()

  // Fora da gestão/departamento, quem entra é quem lidera ou é membro DESTE
  // ministério, seja qual for o papel principal — ver lib/auth/unit-access.
  const canEnterByRole = isManagement || (isDeptRole && ministry.linked_role === role)
  const link = await getWorkspaceMinistryLink(user.id, orgId, role, preview, id)
  if (!canEnterByRole && !link) redirect(`/${slug}/ministerios`)

  const base = `/${slug}/ministerios/${id}`
  // Mesmo molde das unidades (princípio 8): Geral → trabalho → pessoas →
  // relatórios. A primeira aba é o mural + resumo (as conversas ficam no Chat).
  const tabs = [
    { href: base, label: 'Geral', icon: 'geral' as const },
    // Tarefas é do ministério em si: só quem tem vínculo (líder/membro) —
    // gestão e papel de departamento sem vínculo entram no resto, não aqui.
    ...(link ? [{ href: `${base}/tarefas`, label: 'Tarefas', icon: 'tarefas' as const }] : []),
    { href: `${base}/equipe`, label: 'Quadro de Obreiros', icon: 'equipe' as const },
    // Balanço de fim de ano (lib/annual-report): líder do ministério e gestão.
    ...(isManagement || link === 'lider' ? [{ href: `${base}/balanco`, label: 'Balanço', icon: 'balanco' as const }] : []),
  ]

  return (
    <>
      <Header title={ministry.name} trail={[
        isManagement ? { label: 'Ministérios', href: `/${slug}/ministerios` } : { label: 'Início', href: `/${slug}/dashboard` },
      ]} />
      <WorkspaceTabBar tabs={tabs} />
      {children}
    </>
  )
}
