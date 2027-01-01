import { cache } from 'react'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { PROFILE_ROLES, isManagementRole } from '@/lib/auth/permissions'
import { getMinistryLink, getSchoolLink } from '@/lib/auth/unit-access'

// Porta de entrada das telas de unidade e de pessoa. O Next monta o layout e a
// página ao mesmo tempo: se só o layout barra, a página já buscou os dados e
// eles vão junto na resposta, mesmo com a pessoa redirecionada. Por isso TODA
// page.tsx dentro de /ministerios/[id], /escolas/[id] e /pessoas/[personId]
// chama a sua conferência ANTES da primeira consulta. O cache é por
// requisição: layout e página pagam uma vez só.

// Papéis de departamento só entram no ministério ligado à própria função.
const DEPT_ROLES = ['hospitalidade', 'secretaria', 'cozinha', 'manutencao']

const loadViewer = cache(async (slug: string) => {
  const supabase = await createClient()
  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    createAdminClient().from('organizations').select('id').eq('slug', slug).maybeSingle(),
  ])
  if (!user) redirect('/login')
  if (!org) notFound()
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  return { userId: user.id, orgId: org.id as string, role, preview }
})

/** Gestão, departamento ligado ao ministério, ou quem lidera/é membro DESTE ministério. */
export const requireMinistryAccess = cache(async (slug: string, ministryId: string) => {
  const viewer = await loadViewer(slug)
  const [{ data: ministry }, link] = await Promise.all([
    createAdminClient().from('ministries').select('linked_role')
      .eq('id', ministryId).eq('organization_id', viewer.orgId).maybeSingle(),
    getMinistryLink(viewer, ministryId),
  ])
  if (!ministry) notFound()
  const isManagement = isManagementRole(viewer.role)
  const isOwnDepartment = DEPT_ROLES.includes(viewer.role) && ministry.linked_role === viewer.role
  if (!isManagement && !isOwnDepartment && !link) redirect(`/${slug}/ministerios`)
  return { ...viewer, isManagement, link }
})

/** Gestão, ou quem lidera/serve NESTA escola. */
export const requireSchoolAccess = cache(async (slug: string, schoolId: string) => {
  const viewer = await loadViewer(slug)
  const [{ data: school }, link] = await Promise.all([
    createAdminClient().from('schools').select('id')
      .eq('id', schoolId).eq('organization_id', viewer.orgId).maybeSingle(),
    getSchoolLink(viewer, schoolId),
  ])
  if (!school) notFound()
  const isManagement = isManagementRole(viewer.role)
  if (!isManagement && !link) redirect(`/${slug}/escolas`)
  return { ...viewer, isManagement, link }
})

/** Acesso à escola + a turma do endereço é mesmo desta escola. */
export const requireClassAccess = cache(async (slug: string, schoolId: string, classId: string) => {
  const access = await requireSchoolAccess(slug, schoolId)
  const { data: turma } = await createAdminClient().from('school_classes').select('id')
    .eq('id', classId).eq('school_id', schoolId).maybeSingle()
  if (!turma) notFound()
  return access
})

/** Cadastro completo da pessoa (abas de /pessoas/[personId]): gestão e secretaria. */
export const requireProfileAccess = cache(async (slug: string) => {
  const viewer = await loadViewer(slug)
  if (!PROFILE_ROLES.includes(viewer.role as never)) redirect(`/${slug}/pessoas`)
  return viewer
})
