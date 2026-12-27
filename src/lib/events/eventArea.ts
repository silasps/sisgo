import { cache } from 'react'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { getSchoolLink } from '@/lib/auth/unit-access'
import { canCheckInClass } from '@/lib/events/checkinAccess'

// Área do evento (/eventos/[classId]/...): o evento é área própria, não uma
// turma de escola. Por baixo continua sendo schools (school_type 'evento') +
// school_classes (a edição), então as telas de turma são reaproveitadas aqui
// dentro com as abas do evento (lib/classTabs → eventTabs), e os endereços
// antigos em /escolas/[id]/... redirecionam para cá.

/**
 * Evento + edição + quem está vendo, uma vez por requisição (layout e página
 * pedem juntos). Sem acesso de equipe: credenciador vai pro leitor; o resto, 404.
 */
export const loadEventArea = cache(async (slug: string, classId: string) => {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const ctx = { userId: user.id, orgId: org.id, role, preview }

  const { data: turma } = await db.from('school_classes')
    .select('id, name, school_id, schools!inner(id, name, organization_id, school_type)')
    .eq('id', classId).maybeSingle()
  const school = turma?.schools as unknown as { id: string; name: string; organization_id: string; school_type: string | null } | undefined
  if (!turma || !school || school.organization_id !== org.id || school.school_type !== 'evento') notFound()

  const isManagement = isManagementRole(role)
  const link = isManagement ? 'lider' : await getSchoolLink(ctx, school.id)
  if (!link) {
    if (await canCheckInClass(db, ctx, classId)) redirect(`/${slug}/checkin/${classId}`)
    notFound()
  }
  return {
    supabase, db, user, ctx, orgId: org.id, isManagement,
    classId, schoolId: school.id,
    eventName: school.name, editionName: turma.name as string,
    /** Nome para o topo: "Evento — Edição", ou só um quando são iguais. */
    title: school.name === turma.name ? school.name : `${school.name} — ${turma.name}`,
    /** Gestão, quem lidera o evento, o ministério organizador ou a escola ligada. */
    canConfigure: link === 'lider',
  }
})

/** O registro de `schools` é um evento? (endereços antigos redirecionam para /eventos). */
export async function isEventSchool(schoolId: string): Promise<boolean> {
  const { data } = await createAdminClient().from('schools').select('school_type').eq('id', schoolId).maybeSingle()
  return data?.school_type === 'evento'
}

/** Edição mais recente (ativa primeiro) de um evento — para onde vão as telas do evento como um todo. */
export async function latestEditionId(schoolId: string): Promise<string | null> {
  const { data } = await createAdminClient().from('school_classes').select('id, active, starts_at')
    .eq('school_id', schoolId)
    .order('active', { ascending: false })
    .order('starts_at', { ascending: false, nullsFirst: false })
    .limit(1)
  return data?.[0]?.id ?? null
}
