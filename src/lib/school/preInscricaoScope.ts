import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getRolePreview } from '@/lib/role-preview'
import { getMySchools } from '@/lib/auth/unit-access'
import { SCHOOL_APPLICATION_TYPES } from '@/lib/schools'

// Papéis que operam inscrição de aluno em qualquer escola da base — mesma
// lista de `canWrite` em inscricoes/page.tsx. Fora deles, só nas escolas que
// a pessoa lidera (school_leaders, criador, ministério vinculado — ver
// getMySchools).
const WRITE_ANY_SCHOOL_ROLES = ['superadmin', 'admin_base', 'dh']

export type PreInscricaoScope = {
  userId: string
  /** Escolas em que pode criar pré-inscrição de aluno (só tipos que recebem inscrição). */
  schools: Array<{ id: string; name: string }>
}

/**
 * Escolas em que quem está logado pode cadastrar pré-inscrição de aluno à
 * mão ("+ Aluno"). Usado pra montar o seletor do modal e, no servidor, pra
 * recusar destino fora do escopo — o líder do Seminário não pode criar (nem
 * fazer cair) candidato na DTS e vice-versa.
 */
export async function getPreInscricaoScope(orgId: string): Promise<PreInscricaoScope | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: orgUsers } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)
  const rows = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const realRole = rows.find(r => r.roles?.name === 'superadmin')?.roles?.name
    ?? rows.find(r => r.organization_id === orgId)?.roles?.name
    ?? ''
  if (!realRole) return null
  const preview = await getRolePreview(realRole)
  const role = preview?.role ?? realRole

  const db = createAdminClient()
  const { data: schoolRows } = await db
    .from('schools')
    .select('id, name')
    .eq('organization_id', orgId)
    .eq('active', true)
    .in('school_type', [...SCHOOL_APPLICATION_TYPES])
    .order('name')
  const appSchools = (schoolRows ?? []) as Array<{ id: string; name: string }>

  if (WRITE_ANY_SCHOOL_ROLES.includes(role)) return { userId: user.id, schools: appSchools }

  const ledIds = new Set(
    (await getMySchools({ userId: user.id, orgId, role, preview }))
      .filter(s => s.link === 'lider')
      .map(s => s.id),
  )
  return { userId: user.id, schools: appSchools.filter(s => ledIds.has(s.id)) }
}
