import { createAdminClient } from '@/lib/supabase/admin'

const MANAGEMENT_ROLE_NAMES = ['superadmin', 'admin_base', 'lider_base', 'dh']
const SERVICE_ROLE_NAMES = ['manutencao', 'hospitalidade', 'secretaria']

// Eventos que são só do líder da unidade: a gestão não recebe um aviso por
// unidade (pedido do aluno para virar obreiro — o líder da escola dá o
// parecer antes de chegar ao DH; balanço de fim de ano — cada líder preenche
// o da sua unidade e a gestão acompanha em /balanco; desligamento iniciado
// pelo DH por link — o líder só fica sabendo, a gestão é quem conduz).
const UNIT_LEADER_ONLY_EVENTS = ['student_staff_request', 'annual_report', 'staff_termination_info']

export async function getRecipientUserIds(
  eventType: string,
  orgId: string,
  schoolId?: string | null,
  ministryId?: string | null,
): Promise<string[]> {
  const supabase = createAdminClient()
  const userIds = new Set<string>()

  // role_id em organization_users é um uuid (FK para roles.id), não o nome
  // do papel — precisamos resolver os nomes para ids antes de filtrar.
  const { data: roleRows } = await supabase
    .from('roles')
    .select('id, name')
    .in('name', [...new Set([...MANAGEMENT_ROLE_NAMES, ...SERVICE_ROLE_NAMES])])

  const roleIdsByName = new Map((roleRows ?? []).map(r => [r.name, r.id]))
  const roleIds = (names: string[]) => names.map(name => roleIdsByName.get(name)).filter((id): id is string => Boolean(id))

  // Management always gets notified (menos nos eventos só do líder da unidade)
  if (!UNIT_LEADER_ONLY_EVENTS.includes(eventType)) {
    const { data: managers } = await supabase
      .from('organization_users')
      .select('user_id')
      .eq('organization_id', orgId)
      .eq('active', true)
      .in('role_id', roleIds(MANAGEMENT_ROLE_NAMES))

    for (const m of managers ?? []) userIds.add(m.user_id)
  }

  // School-scoped events → notify school leaders — e quem lidera o
  // ministério vinculado à escola (linked_ministry_id, migration 147), que
  // também lidera a escola (ver getMySchools em lib/auth/unit-access).
  const ministryIdsToNotify = new Set<string>()
  if (schoolId && ['interest_form', 'student_application', 'staff_application', 'staff_interest_form', 'staff_termination_request', 'staff_termination_info', 'student_staff_request', 'annual_report'].includes(eventType)) {
    const [{ data: leaders }, { data: school }] = await Promise.all([
      supabase.from('school_leaders').select('user_id').eq('school_id', schoolId),
      supabase.from('schools').select('linked_ministry_id').eq('id', schoolId).maybeSingle(),
    ])

    for (const l of leaders ?? []) userIds.add(l.user_id)
    if (school?.linked_ministry_id) ministryIdsToNotify.add(school.linked_ministry_id)
  }

  // Obreiro com destino ministério (pré-inscrição ou candidatura) → líderes
  // desse ministério — antes só a escola era considerada e líder de
  // ministério nunca era avisado.
  if (ministryId && ['staff_application', 'staff_interest_form', 'staff_termination_request', 'staff_termination_info', 'annual_report'].includes(eventType)) {
    ministryIdsToNotify.add(ministryId)
    // Ministério com escola vinculada: é o mesmo time — quem está cadastrado
    // como líder da escola também é avisado (ver getLinkedMinistryIds).
    const { data: linkedSchool } = await supabase
      .from('schools').select('id').eq('linked_ministry_id', ministryId).maybeSingle()
    if (linkedSchool) {
      const { data: schoolLeaders } = await supabase
        .from('school_leaders').select('user_id').eq('school_id', linkedSchool.id)
      for (const l of schoolLeaders ?? []) userIds.add(l.user_id)
    }
  }

  if (ministryIdsToNotify.size > 0) {
    const { data: ministryLeaders } = await supabase
      .from('ministry_leaders')
      .select('user_id')
      .in('ministry_id', [...ministryIdsToNotify])

    for (const l of ministryLeaders ?? []) userIds.add(l.user_id)
  }

  // Ministry requests → notify ministry leaders
  if (eventType === 'ministry_request') {
    // Ministry ID comes from the payload, handled in processEvent
  }

  // Service requests → notify department heads
  if (eventType === 'service_request') {
    const { data: deptUsers } = await supabase
      .from('organization_users')
      .select('user_id')
      .eq('organization_id', orgId)
      .eq('active', true)
      .in('role_id', roleIds(SERVICE_ROLE_NAMES))

    for (const d of deptUsers ?? []) userIds.add(d.user_id)
  }

  return Array.from(userIds)
}
