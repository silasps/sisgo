import { createClient } from '@/lib/supabase/server'
import { Header } from '@/components/layout/Header'
import { WorkspaceTabBar } from '@/components/layout/WorkspaceTabBar'
import { redirect, notFound } from 'next/navigation'
import { isManagementRole } from '@/lib/auth/permissions'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { getSchoolLink } from '@/lib/auth/unit-access'
import { participantNoun } from '@/lib/schools'

type Props = {
  children: React.ReactNode
  params: Promise<{ slug: string; id: string }>
}

export default async function EscolaWorkspaceLayout({ children, params }: Props) {
  const { slug, id } = await params
  const supabase = await createClient()

  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('organizations').select('id').eq('slug', slug).single(),
  ])
  if (!user || !org) notFound()
  const orgId = org.id

  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, orgId)
  const isManagement = isManagementRole(role)

  const { data: escola } = await supabase
    .from('schools')
    .select('id, name, school_type')
    .eq('id', id)
    .eq('organization_id', orgId)
    .single()
  if (!escola) notFound()

  // Fora da gestão, quem entra é quem tem vínculo com ESTA escola (líder ou
  // obreiro), seja qual for o papel principal — ver lib/auth/unit-access.
  const link = await getSchoolLink({ userId: user.id, orgId, role, preview }, id)
  if (!isManagement && !link) redirect(`/${slug}/escolas`)

  const canConfigure = isManagement || link === 'lider'
  const isEvent = escola.school_type === 'evento'
  const base = `/${slug}/escolas/${id}`
  // Mesmo molde das unidades (princípio 8): Geral → trabalho (turmas,
  // tarefas) → pessoas → relatórios → configurações. Turma é coisa do dia a dia — tem aba própria, não fica dentro de
  // Configurações (antes o alsoMatches de turmas deixava "Configurações"
  // acesa dentro da turma e o menu nunca mudava).
  const tabs = [
    { href: base, label: 'Geral', icon: 'geral' as const },
    { href: `${base}/turmas`, label: isEvent ? 'Edições' : 'Turmas', icon: 'turmas' as const },
    // Tarefas é da escola em si: só quem tem vínculo (líder/obreiro) — a
    // gestão sem vínculo entra no resto da escola, não aqui.
    ...(link ? [{ href: `${base}/tarefas`, label: 'Tarefas', icon: 'tarefas' as const }] : []),
    { href: `${base}/alunos`, label: participantNoun(escola.school_type, { plural: true }), icon: 'alunos' as const },
    { href: `${base}/equipe`, label: 'Quadro de Obreiros', icon: 'equipe' as const },
    // Balanço de fim de ano (lib/annual-report): líder da escola e gestão.
    ...(canConfigure || isManagement ? [{ href: `${base}/balanco`, label: 'Balanço', icon: 'balanco' as const }] : []),
    ...(canConfigure ? [
      { href: `${base}/pesquisa`, label: 'Pesquisa de Satisfação', icon: 'pesquisa' as const },
      { href: `${base}/configuracoes`, label: 'Configurações', icon: 'configuracoes' as const, alsoMatches: [`${base}/formulario`, `${base}/formulario-evento`] },
    ] : []),
  ]

  return (
    <>
      {/* "Você está aqui": evento é área própria (menu Eventos); fora da
          gestão a lista de escolas devolveria a pessoa pra cá — volta ao Início. */}
      <Header title={escola.name} trail={[
        isEvent ? { label: 'Eventos', href: `/${slug}/eventos?todos=1` }
          : isManagement ? { label: 'Escolas', href: `/${slug}/escolas` }
          : { label: 'Início', href: `/${slug}/dashboard` },
      ]} />
      <WorkspaceTabBar tabs={tabs} />
      {children}
    </>
  )
}
