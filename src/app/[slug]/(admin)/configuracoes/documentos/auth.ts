import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'

/** Só a gestão (inclui o DH) cria, publica e vê quem assinou. */
export async function requireDocumentManager(slug: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id, name').eq('slug', slug).maybeSingle()
  if (!org) return null
  const { role } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  return isManagementRole(role) ? { db, orgId: org.id as string, orgName: org.name as string, userId: user.id } : null
}
