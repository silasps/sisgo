import { requireClassAccess } from '@/lib/auth/page-access'
import { createAdminClient } from '@/lib/supabase/admin'
import { WorkspaceTabBar } from '@/components/layout/WorkspaceTabBar'
import { classTabs } from '@/lib/classTabs'

type Props = {
  children: React.ReactNode
  params: Promise<{ slug: string; id: string; classId: string }>
}

// Segundo nível de abas: a turma dentro da escola (o acesso já foi
// conferido no layout da escola). Sem isso, a turma e os participantes
// dela ficavam sob "Configurações" e não havia como saber onde se estava.
export default async function TurmaLayout({ children, params }: Props) {
  const { slug, id, classId } = await params
  await requireClassAccess(slug, id, classId)
  const { data: turma } = await createAdminClient().from('school_classes')
    .select('name, school_id, schools(school_type)').eq('id', classId).maybeSingle()
  if (!turma || turma.school_id !== id) return <>{children}</>
  const schoolType = (turma.schools as unknown as { school_type: string | null } | null)?.school_type
  return (
    <>
      <WorkspaceTabBar variant="sub" title={turma.name} tabs={classTabs(slug, id, classId, schoolType)} />
      {children}
    </>
  )
}
