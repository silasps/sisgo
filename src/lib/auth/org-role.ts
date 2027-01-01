import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'
import { asLooseClient } from '@/lib/supabase/loose-client'
import { getRolePreview, isSimulatingRole } from '@/lib/role-preview'
import { createClient } from '@/lib/supabase/server'

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>

type OrganizationUserRoleRow = {
  organization_id: string | null
  roles: { name: string } | { name: string }[] | null
}

type LinkedRow = { ministry_id: string; ministries: { linked_role: string | null } | null }

function roleName(row: OrganizationUserRoleRow | undefined) {
  const roles = row?.roles
  if (Array.isArray(roles)) return roles[0]?.name ?? ''
  return roles?.name ?? ''
}

async function loadOrganizationRole(userId: string, organizationId: string) {
  const supabase = await createClient()
  const db = createAdminClient()

  // Tudo que não depende do papel sai junto, numa rodada só (antes eram 4-5
  // consultas em fila, e esta função roda em quase toda tela).
  const [{ data: orgUsers }, { data: orgData }, { data: orgUserData }, { data: staffProfile }, { data: leaderRows }] = await Promise.all([
    supabase
      .from('organization_users')
      .select('organization_id, roles(name)')
      .eq('user_id', userId)
      .eq('active', true),
    db.from('organizations').select('role_accumulations').eq('id', organizationId).single(),
    db.from('organization_users').select('extra_roles').eq('user_id', userId).eq('organization_id', organizationId).eq('active', true).single(),
    db.from('staff_profiles').select('person_id').eq('organization_id', organizationId).eq('user_id', userId).maybeSingle(),
    db.from('ministry_leaders').select('ministry_id, ministries(linked_role)').eq('user_id', userId).eq('organization_id', organizationId),
  ])

  const rows = (orgUsers ?? []) as unknown as OrganizationUserRoleRow[]
  const superadminRow = rows.find(row => roleName(row) === 'superadmin')
  const supervisorRow = rows.find(row => roleName(row) === 'supervisor_bases')
  const currentOrgRow = rows.find(row => row.organization_id === organizationId)

  let realRole = roleName(superadminRow) || roleName(currentOrgRow) || roleName(supervisorRow)

  // Papéis vindos de ministério com `linked_role` (Hospitalidade/Secretaria/
  // DH/Cozinha/Manutenção/Comunicação) — mesmo cálculo de `linkedRoles` já
  // usado em layout.tsx pro menu, agora disponível pra qualquer página que
  // precise checar permissão da mesma forma (nunca só pelo papel principal,
  // senão quem tem esse acesso só por acumulação cai em notFound()).
  const personId = staffProfile?.person_id

  // Segunda rodada: supervisão (só supervisor) e vínculo de membro (só quem
  // tem staff_profile), juntos.
  const [supervisedRes, memberRes] = await Promise.all([
    realRole === 'supervisor_bases' && supervisorRow
      ? asLooseClient(db).rpc('supervised_base_ids', { target_user_id: userId })
      : Promise.resolve(null),
    personId
      ? db.from('ministry_members').select('ministry_id, ministries(linked_role)').eq('person_id', personId).eq('active', true)
      : Promise.resolve({ data: [] as LinkedRow[] }),
  ])
  if (supervisedRes) {
    const supervisedIds = new Set(
      ((supervisedRes.data ?? []) as Array<{ organization_id: string }>).map(row => row.organization_id)
    )
    realRole = supervisedIds.has(organizationId) ? 'lider_base' : realRole
  }

  const preview = await getRolePreview(realRole)
  const displayRole = preview?.role ?? realRole

  const accumulations = (orgData?.role_accumulations as Record<string, string[]> | null) ?? {}
  const accumulatedRoles: string[] = accumulations[displayRole] ?? []
  const simulating = isSimulatingRole(preview)
  const extraRoles: string[] = simulating ? [] : (orgUserData?.extra_roles as string[] | null) ?? []

  // Superadmin no "Visualizar como": papéis extras e vínculos reais do próprio
  // superadmin não valem — só a unidade escolhida importa (sem unidade,
  // nenhuma), mesmo princípio de lib/auth/unit-access.ts. Sem isso,
  // toda página que usa `allRoles`/`linkedRoles` pra liberar acesso
  // ministério-scoped (ex. comunicacao/page.tsx) dava notFound() durante o
  // preview, porque a query original ignorava a unidade escolhida e olhava
  // só os vínculos reais do superadmin logado.
  const previewMinistryId = (preview?.role === 'lider_ministerio' || preview?.role === 'obreiro_ministerio' || preview?.asDhUnitLeader)
    ? preview.ministryId
    : null

  let linkedSource: LinkedRow[]
  if (previewMinistryId) {
    const { data } = await db
      .from('ministries')
      .select('id, linked_role')
      .eq('id', previewMinistryId)
      .eq('organization_id', organizationId)
      .maybeSingle()
    linkedSource = data ? [{ ministry_id: data.id, ministries: { linked_role: data.linked_role } }] : []
  } else if (simulating) {
    linkedSource = []
  } else {
    linkedSource = [...((leaderRows ?? []) as unknown as LinkedRow[]), ...((memberRes.data ?? []) as unknown as LinkedRow[])]
  }
  const linkedRoles = linkedSource
    .map(r => (r.ministries as { linked_role: string | null } | null)?.linked_role)
    .filter((r): r is string => !!r)

  const allRoles = [displayRole, ...accumulatedRoles, ...extraRoles, ...linkedRoles]

  return {
    realRole,
    role: displayRole,
    preview,
    accumulatedRoles,
    extraRoles,
    linkedRoles,
    allRoles,
  }
}

// Memoizado por requisição (React cache): layout, página e componentes que
// pedem o papel na mesma renderização reaproveitam o mesmo resultado.
const loadOrganizationRoleCached = cache(loadOrganizationRole)

export async function getCurrentOrganizationRole(
  // Mantido por compatibilidade com quem já chama assim; o cliente do usuário
  // é criado aqui dentro (mesmos cookies da requisição).
  _supabase: ServerSupabaseClient,
  userId: string,
  organizationId: string
) {
  const result = await loadOrganizationRoleCached(userId, organizationId)
  // Cópia rasa dos arrays: quem recebe pode alterar sem afetar o cache.
  return {
    ...result,
    accumulatedRoles: [...result.accumulatedRoles],
    extraRoles: [...result.extraRoles],
    linkedRoles: [...result.linkedRoles],
    allRoles: [...result.allRoles],
  }
}
