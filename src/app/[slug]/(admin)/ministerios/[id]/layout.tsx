import { Header } from '@/components/layout/Header'
import { WorkspaceTabBar } from '@/components/layout/WorkspaceTabBar'
import { notFound } from 'next/navigation'
import { requireMinistryAccess } from '@/lib/auth/page-access'
import { getWorkspaceMinistry } from './_data'

type Props = {
  children: React.ReactNode
  params: Promise<{ slug: string; id: string }>
}

export default async function MinisterioWorkspaceLayout({ children, params }: Props) {
  const { slug, id } = await params

  // Quem entra: gestão, departamento ligado ao ministério, ou quem lidera/é
  // membro DESTE — a mesma conferência das páginas (lib/auth/page-access).
  const { orgId, isManagement, link } = await requireMinistryAccess(slug, id)
  const ministry = await getWorkspaceMinistry(orgId, id)
  if (!ministry) notFound()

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
