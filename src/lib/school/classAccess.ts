import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canLeadSchool } from '@/lib/auth/unit-access'

/**
 * Para server actions que recebem só o id da turma (ou de algo dentro dela):
 * libera quem lidera a escola dessa turma ou é da gestão. Devolve o
 * school_id quando pode, null quando não.
 */
export async function leadSchoolOfClass(classId: string): Promise<string | null> {
  if (!classId) return null
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const db = createAdminClient()
  const { data: turma } = await db.from('school_classes')
    .select('school_id, schools(organization_id)').eq('id', classId).maybeSingle()
  const orgId = (turma?.schools as unknown as { organization_id: string } | null)?.organization_id
  if (!turma || !orgId) return null
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, orgId)
  return (await canLeadSchool({ userId: user.id, orgId, role, preview }, turma.school_id)) ? turma.school_id : null
}
