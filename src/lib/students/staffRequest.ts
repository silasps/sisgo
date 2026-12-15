import { createAdminClient } from '@/lib/supabase/admin'
import { addDaysIso, todayIso } from '@/lib/staff/leavePolicy'

/**
 * Aluno da ETED pede para servir como obreiro (migration 178).
 *
 * Decisões do usuário (2026-12-15):
 *   • o líder da escola informa na turma o fim da fase teórica
 *     (school_classes.theory_ends_on);
 *   • o pedido aparece para o aluno 4 semanas antes desse dia — ou antes, se
 *     o líder liberar (staff_request_open) — e fica até o fim da turma;
 *   • o líder da escola dá o parecer primeiro; aí o pedido vira uma
 *     pré-inscrição de obreiro (staff_interest_forms) marcada como vinda da
 *     ETED e segue para o DH e o ministério/escola escolhido.
 */

export const STAFF_REQUEST_LEAD_DAYS = 28

export type StaffRequestStatus = 'aguardando_lider' | 'encaminhado' | 'cancelado'
export type LeaderOpinion = 'recomendo' | 'recomendo_ressalvas' | 'nao_recomendo'

export const OPINION_LABELS: Record<LeaderOpinion, string> = {
  recomendo: 'Recomendo',
  recomendo_ressalvas: 'Recomendo com ressalvas',
  nao_recomendo: 'Não recomendo',
}

export const OPINION_COLORS: Record<LeaderOpinion, string> = {
  recomendo: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  recomendo_ressalvas: 'bg-amber-50 text-amber-700 border-amber-200',
  nao_recomendo: 'bg-red-50 text-red-700 border-red-200',
}

export type StaffRequestWindow = {
  personId: string
  classId: string
  className: string
  schoolId: string
  schoolName: string
  theoryEndsOn: string | null
  endsAt: string | null
  /** Dia em que o pedido abre sozinho (fim da teoria − 4 semanas). */
  opensOn: string | null
  open: boolean
}

export type StaffRequest = {
  id: string
  organization_id: string
  person_id: string
  user_id: string | null
  class_id: string | null
  school_id: string | null
  destination_ministry_id: string | null
  destination_school_id: string | null
  motivation: string
  status: StaffRequestStatus
  leader_opinion: LeaderOpinion | null
  leader_comment: string | null
  leader_id: string | null
  leader_at: string | null
  staff_interest_form_id: string | null
  created_at: string
}

const REQUEST_COLS = 'id, organization_id, person_id, user_id, class_id, school_id, destination_ministry_id, destination_school_id, motivation, status, leader_opinion, leader_comment, leader_id, leader_at, staff_interest_form_id, created_at'

type ClassRow = {
  class_id: string
  person_id: string
  school_classes: {
    id: string; name: string; active: boolean; ends_at: string | null
    theory_ends_on: string | null; staff_request_open: boolean
    schools: { id: string; name: string; school_type: string; organization_id: string } | null
  } | null
}

/**
 * Turma de ETED em que o aluno está (matrícula ativa, turma ativa) e se o
 * pedido para servir como obreiro está aberto para ele agora. `null` quando
 * não é aluno de ETED ou já é obreiro ativo.
 */
export async function getStaffRequestWindow(orgId: string, personIds: string[]): Promise<StaffRequestWindow | null> {
  if (!personIds.length) return null
  const db = createAdminClient()

  const { data: staff } = await db.from('staff_profiles')
    .select('id').eq('organization_id', orgId).in('person_id', personIds).eq('active', true).limit(1)
  if ((staff ?? []).length > 0) return null

  const { data } = await db.from('class_students')
    .select('class_id, person_id, school_classes!inner(id, name, active, ends_at, theory_ends_on, staff_request_open, schools!inner(id, name, school_type, organization_id))')
    .in('person_id', personIds)
    .eq('status', 'ativo')

  const today = todayIso()
  const rows = ((data ?? []) as unknown as ClassRow[])
    .filter(r => r.school_classes?.active && r.school_classes.schools?.organization_id === orgId && r.school_classes.schools.school_type === 'eted')
    // Turma que ainda não terminou; a mais próxima do fim primeiro.
    .filter(r => !r.school_classes!.ends_at || r.school_classes!.ends_at.slice(0, 10) >= today)
    .sort((a, b) => (a.school_classes!.ends_at ?? '9999').localeCompare(b.school_classes!.ends_at ?? '9999'))

  const row = rows[0]
  if (!row) return null
  const c = row.school_classes!
  const opensOn = c.theory_ends_on ? addDaysIso(c.theory_ends_on, -STAFF_REQUEST_LEAD_DAYS) : null
  return {
    personId: row.person_id,
    classId: c.id,
    className: c.name,
    schoolId: c.schools!.id,
    schoolName: c.schools!.name,
    theoryEndsOn: c.theory_ends_on,
    endsAt: c.ends_at,
    opensOn,
    open: c.staff_request_open || (!!opensOn && today >= opensOn),
  }
}

/** Pedido mais recente que não foi cancelado (o aluno vê o andamento). */
export async function getLatestStaffRequest(orgId: string, personIds: string[]): Promise<StaffRequest | null> {
  if (!personIds.length) return null
  const { data } = await createAdminClient().from('student_staff_requests')
    .select(REQUEST_COLS)
    .eq('organization_id', orgId)
    .in('person_id', personIds)
    .neq('status', 'cancelado')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return (data as StaffRequest | null) ?? null
}

export type PendingStaffRequest = StaffRequest & {
  personName: string
  className: string | null
  destinationLabel: string
}

/** Pedidos esperando o parecer do líder desta escola. */
export async function getPendingStaffRequestsForSchool(orgId: string, schoolId: string): Promise<PendingStaffRequest[]> {
  const db = createAdminClient()
  const { data } = await db.from('student_staff_requests')
    .select(`${REQUEST_COLS}, people(full_name), school_classes(name)`)
    .eq('organization_id', orgId)
    .eq('school_id', schoolId)
    .eq('status', 'aguardando_lider')
    .order('created_at', { ascending: true })
  const rows = (data ?? []) as unknown as Array<StaffRequest & { people: { full_name: string } | null; school_classes: { name: string } | null }>
  if (!rows.length) return []
  const labels = await destinationLabels(rows)
  return rows.map(r => ({
    ...r,
    personName: r.people?.full_name ?? '—',
    className: r.school_classes?.name ?? null,
    destinationLabel: labels(r),
  }))
}

/** "Ministério X" / "Escola Y" / "Ainda não sabe" para cada pedido. */
export async function destinationLabels(rows: Array<Pick<StaffRequest, 'destination_ministry_id' | 'destination_school_id'>>) {
  const db = createAdminClient()
  const mIds = [...new Set(rows.map(r => r.destination_ministry_id).filter(Boolean))] as string[]
  const sIds = [...new Set(rows.map(r => r.destination_school_id).filter(Boolean))] as string[]
  const [{ data: ms }, { data: ss }] = await Promise.all([
    mIds.length ? db.from('ministries').select('id, name').in('id', mIds) : Promise.resolve({ data: [] }),
    sIds.length ? db.from('schools').select('id, name').in('id', sIds) : Promise.resolve({ data: [] }),
  ])
  const mName = new Map(((ms ?? []) as Array<{ id: string; name: string }>).map(m => [m.id, m.name]))
  const sName = new Map(((ss ?? []) as Array<{ id: string; name: string }>).map(s => [s.id, s.name]))
  return (r: Pick<StaffRequest, 'destination_ministry_id' | 'destination_school_id'>) =>
    r.destination_ministry_id ? `Ministério ${mName.get(r.destination_ministry_id) ?? ''}`.trim()
      : r.destination_school_id ? `Escola ${sName.get(r.destination_school_id) ?? ''}`.trim()
      : 'Ainda não sabe onde servir'
}

/** Para Inscrições: pedido de origem (com o parecer) das pré-inscrições de obreiro. */
export async function getStaffRequestsByIds(ids: string[]): Promise<Map<string, StaffRequest & { leaderName: string | null; schoolName: string | null; className: string | null }>> {
  const out = new Map<string, StaffRequest & { leaderName: string | null; schoolName: string | null; className: string | null }>()
  if (!ids.length) return out
  const db = createAdminClient()
  const { data } = await db.from('student_staff_requests')
    .select(`${REQUEST_COLS}, schools:school_id(name), school_classes(name)`)
    .in('id', ids)
  const rows = (data ?? []) as unknown as Array<StaffRequest & { schools: { name: string } | null; school_classes: { name: string } | null }>
  const leaderIds = [...new Set(rows.map(r => r.leader_id).filter(Boolean))] as string[]
  const leaderNames = new Map<string, string>()
  for (const id of leaderIds) {
    const { data: u } = await db.auth.admin.getUserById(id)
    const meta = (u.user?.user_metadata ?? {}) as Record<string, unknown>
    const name = meta.full_name ?? meta.name
    const display = typeof name === 'string' && name.trim() ? name : u.user?.email ?? null
    if (display) leaderNames.set(id, display)
  }
  for (const r of rows) {
    out.set(r.id, {
      ...r,
      leaderName: r.leader_id ? leaderNames.get(r.leader_id) ?? null : null,
      schoolName: r.schools?.name ?? null,
      className: r.school_classes?.name ?? null,
    })
  }
  return out
}
