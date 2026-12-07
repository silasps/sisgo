import { randomBytes } from 'crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import type { UnitRef } from '@/lib/staff-loans'
import {
  computeRetainedUntil, TERMINATION_REASON_LABELS, OPEN_TERMINATION_STATUSES, TERMINATION_STATUS_LABEL,
  type TerminationStatus,
} from './terminationPolicy'
export { OPEN_TERMINATION_STATUSES, TERMINATION_STATUS_LABEL, AGREES_LABEL, DECLARATION_TEXT, type TerminationStatus } from './terminationPolicy'
import { getPersonFinanceSummary } from '@/lib/finance/personFinanceStatus'

// Processo de desligamento de obreiro (migration 175):
//   obreiro envia o formulário (Configurações da conta) → líder dá o OK →
//   DH conclui (revoga acesso, tira das unidades/lideranças, gera termo e a
//   entrevista de saída). O líder também pode iniciar: aí o obreiro recebe o
//   aviso, envia o formulário e o pedido vai direto pro DH.
// Sem assinatura presencial — o envio do formulário com a declaração aceita
// é a formalização. O desligamento direto do DH (sem formulário) continua
// existindo para casos excepcionais e usa o mesmo concludeTermination.

type Admin = ReturnType<typeof createAdminClient>

export type TerminationRequest = {
  id: string
  personId: string
  personName: string
  origin: 'obreiro' | 'lider'
  status: TerminationStatus
  statusLabel: string
  unitName: string | null
  schoolId: string | null
  ministryId: string | null
  reasonCategory: string | null
  reasonLabel: string | null
  reasonText: string | null
  talkedToLeader: boolean | null
  agreesWithLeadership: string | null
  desiredLastDay: string | null
  declarationAccepted: boolean
  formSubmittedAt: string | null
  formSubmittedByName: string | null
  leaderReviewedAt: string | null
  leaderReviewedByName: string | null
  leaderNotes: string | null
  requestedByName: string | null
  createdAt: string
  daysOpen: number
}

const REQUEST_COLUMNS = 'id, person_id, origin, status, school_id, ministry_id, reason_category, reason_text, talked_to_leader, agrees_with_leadership, desired_last_day, declaration_accepted, form_submitted_at, form_submitted_by, leader_reviewed_at, leader_reviewed_by, leader_notes, requested_by, created_at, people(full_name), schools(name), ministries(name)'

type RequestRow = {
  id: string; person_id: string; origin: 'obreiro' | 'lider'; status: TerminationStatus
  school_id: string | null; ministry_id: string | null
  reason_category: string | null; reason_text: string | null; talked_to_leader: boolean | null
  agrees_with_leadership: string | null; desired_last_day: string | null; declaration_accepted: boolean
  form_submitted_at: string | null; form_submitted_by: string | null
  leader_reviewed_at: string | null; leader_reviewed_by: string | null; leader_notes: string | null
  requested_by: string | null; created_at: string
  people: { full_name: string } | null; schools: { name: string } | null; ministries: { name: string } | null
}

async function userNames(db: Admin, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))]
  const out = new Map<string, string>()
  await Promise.all(unique.map(async id => {
    const { data } = await db.auth.admin.getUserById(id)
    const meta = data.user?.user_metadata as { full_name?: string } | undefined
    out.set(id, meta?.full_name || data.user?.email || 'alguém')
  }))
  return out
}

async function mapRequests(db: Admin, rows: RequestRow[]): Promise<TerminationRequest[]> {
  const names = await userNames(db, rows.flatMap(r => [r.form_submitted_by, r.leader_reviewed_by, r.requested_by]))
  return rows.map(r => ({
    id: r.id,
    personId: r.person_id,
    personName: r.people?.full_name ?? '—',
    origin: r.origin,
    status: r.status,
    statusLabel: TERMINATION_STATUS_LABEL[r.status],
    unitName: r.schools?.name ?? r.ministries?.name ?? null,
    schoolId: r.school_id,
    ministryId: r.ministry_id,
    reasonCategory: r.reason_category,
    reasonLabel: r.reason_category ? TERMINATION_REASON_LABELS[r.reason_category] ?? r.reason_category : null,
    reasonText: r.reason_text,
    talkedToLeader: r.talked_to_leader,
    agreesWithLeadership: r.agrees_with_leadership,
    desiredLastDay: r.desired_last_day,
    declarationAccepted: r.declaration_accepted,
    formSubmittedAt: r.form_submitted_at,
    formSubmittedByName: r.form_submitted_by ? names.get(r.form_submitted_by) ?? null : null,
    leaderReviewedAt: r.leader_reviewed_at,
    leaderReviewedByName: r.leader_reviewed_by ? names.get(r.leader_reviewed_by) ?? null : null,
    leaderNotes: r.leader_notes,
    requestedByName: r.requested_by ? names.get(r.requested_by) ?? null : null,
    createdAt: r.created_at,
    daysOpen: Math.floor((Date.now() - new Date(r.created_at).getTime()) / 86_400_000),
  }))
}

/** Escolas (school_staff) e ministérios (ministry_members) onde a pessoa serve hoje. */
export async function getServingUnits(orgId: string, personId: string): Promise<(UnitRef & { name: string })[]> {
  const db = createAdminClient()
  const [{ data: schools }, { data: ministries }] = await Promise.all([
    db.from('school_staff').select('school_id, schools!inner(name, organization_id)')
      .eq('person_id', personId).eq('active', true).eq('schools.organization_id', orgId),
    db.from('ministry_members').select('ministry_id, ministries!inner(name, organization_id)')
      .eq('person_id', personId).eq('active', true).eq('ministries.organization_id', orgId),
  ])
  return [
    ...((schools ?? []) as unknown as { school_id: string; schools: { name: string } }[])
      .map(s => ({ type: 'school' as const, id: s.school_id, name: s.schools.name })),
    ...((ministries ?? []) as unknown as { ministry_id: string; ministries: { name: string } }[])
      .map(m => ({ type: 'ministry' as const, id: m.ministry_id, name: m.ministries.name })),
  ]
}

export async function getOpenTerminationForPerson(orgId: string, personId: string): Promise<TerminationRequest | null> {
  const db = createAdminClient()
  const { data } = await db.from('staff_termination_requests').select(REQUEST_COLUMNS)
    .eq('organization_id', orgId).eq('person_id', personId).in('status', [...OPEN_TERMINATION_STATUSES]).maybeSingle()
  if (!data) return null
  return (await mapRequests(db, [data as unknown as RequestRow]))[0]
}

export async function getTerminationRequestById(orgId: string, id: string): Promise<TerminationRequest | null> {
  const db = createAdminClient()
  const { data } = await db.from('staff_termination_requests').select(REQUEST_COLUMNS)
    .eq('organization_id', orgId).eq('id', id).maybeSingle()
  if (!data) return null
  return (await mapRequests(db, [data as unknown as RequestRow]))[0]
}

/** Todos os desligamentos em andamento na base (DH: /processos). */
export async function getOpenTerminations(orgId: string): Promise<TerminationRequest[]> {
  const db = createAdminClient()
  const { data } = await db.from('staff_termination_requests').select(REQUEST_COLUMNS)
    .eq('organization_id', orgId).in('status', [...OPEN_TERMINATION_STATUSES]).order('created_at', { ascending: true })
  return mapRequests(db, (data ?? []) as unknown as RequestRow[])
}

/**
 * Desligamentos em andamento de quem serve na unidade (Quadro de Obreiros).
 * Escola e ministério vinculados (linked_ministry_id) contam como o mesmo time.
 */
export async function getOpenTerminationsForUnit(orgId: string, unit: UnitRef): Promise<TerminationRequest[]> {
  const db = createAdminClient()
  let schoolId: string | null = unit.type === 'school' ? unit.id : null
  let ministryId: string | null = unit.type === 'ministry' ? unit.id : null
  if (unit.type === 'school') {
    const { data } = await db.from('schools').select('linked_ministry_id').eq('id', unit.id).maybeSingle()
    ministryId = data?.linked_ministry_id ?? null
  } else {
    const { data } = await db.from('schools').select('id').eq('linked_ministry_id', unit.id).maybeSingle()
    schoolId = data?.id ?? null
  }
  // Quem serve na unidade (o pedido guarda só a unidade principal — quem
  // serve em mais de um lugar aparece nos dois).
  const [{ data: staff }, { data: members }] = await Promise.all([
    schoolId ? db.from('school_staff').select('person_id').eq('school_id', schoolId).eq('active', true) : Promise.resolve({ data: [] }),
    ministryId ? db.from('ministry_members').select('person_id').eq('ministry_id', ministryId).eq('active', true) : Promise.resolve({ data: [] }),
  ])
  const personIds = [...new Set([...(staff ?? []), ...(members ?? [])].map(r => (r as { person_id: string }).person_id))]
  const unitFilter = [schoolId && `school_id.eq.${schoolId}`, ministryId && `ministry_id.eq.${ministryId}`, personIds.length > 0 && `person_id.in.(${personIds.join(',')})`]
    .filter(Boolean).join(',')
  if (!unitFilter) return []
  const { data } = await db.from('staff_termination_requests').select(REQUEST_COLUMNS)
    .eq('organization_id', orgId).in('status', [...OPEN_TERMINATION_STATUSES]).or(unitFilter)
    .order('created_at', { ascending: true })
  return mapRequests(db, (data ?? []) as unknown as RequestRow[])
}

/** Obreiros ativos da unidade (pra "Iniciar desligamento" do líder). */
export async function getUnitPeople(unit: UnitRef): Promise<{ personId: string; name: string }[]> {
  const db = createAdminClient()
  const { data } = unit.type === 'school'
    ? await db.from('school_staff').select('person_id, people(full_name)').eq('school_id', unit.id).eq('active', true)
    : await db.from('ministry_members').select('person_id, people(full_name)').eq('ministry_id', unit.id).eq('active', true)
  const rows = (data ?? []) as unknown as { person_id: string; people: { full_name: string } | null }[]
  const seen = new Set<string>()
  return rows.filter(r => !seen.has(r.person_id) && seen.add(r.person_id))
    .map(r => ({ personId: r.person_id, name: r.people?.full_name ?? '—' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export type TerminationChecklist = {
  financePending: boolean
  financeLabel: string | null
  activeRoom: string | null
  units: string[]
  leaderships: string[]
}

/** Pendências de saída — só aviso pro DH, não bloqueia a conclusão. */
export async function getTerminationChecklist(orgId: string, personId: string): Promise<TerminationChecklist> {
  const db = createAdminClient()
  const [finance, units, { data: profiles }, { data: room }] = await Promise.all([
    getPersonFinanceSummary(orgId, personId),
    getServingUnits(orgId, personId),
    db.from('staff_profiles').select('user_id').eq('organization_id', orgId).eq('person_id', personId),
    db.from('room_allocations').select('rooms(name), beds(label)').eq('person_id', personId)
      .in('status', ['confirmada', 'checkin']).order('check_in', { ascending: false }).limit(1).maybeSingle(),
  ])
  const userIds = (profiles ?? []).map(p => p.user_id).filter((id): id is string => !!id)
  const [{ data: sl }, { data: ml }] = userIds.length > 0
    ? await Promise.all([
      db.from('school_leaders').select('schools(name)').eq('organization_id', orgId).in('user_id', userIds),
      db.from('ministry_leaders').select('ministries(name)').eq('organization_id', orgId).in('user_id', userIds),
    ])
    : [{ data: [] }, { data: [] }]
  const roomRow = room as unknown as { rooms: { name: string } | null; beds: { label: string } | null } | null
  const financePending = finance.overdueCount > 0 || finance.pendingCount > 0
  return {
    financePending,
    financeLabel: financePending
      ? [finance.overdueCount > 0 && `${finance.overdueCount} em atraso`, finance.pendingCount > 0 && `${finance.pendingCount} pendente(s)`].filter(Boolean).join(', ')
      : null,
    activeRoom: roomRow ? [roomRow.rooms?.name, roomRow.beds?.label].filter(Boolean).join(' — ') || 'quarto alocado' : null,
    units: units.map(u => u.name),
    leaderships: [
      ...((sl ?? []) as unknown as { schools: { name: string } | null }[]).map(r => r.schools?.name).filter((n): n is string => !!n),
      ...((ml ?? []) as unknown as { ministries: { name: string } | null }[]).map(r => r.ministries?.name).filter((n): n is string => !!n),
    ],
  }
}

/**
 * Conclui o desligamento (DH): revoga o acesso, tira a pessoa das escolas,
 * ministérios e lideranças, registra o termo (staff_terminations) e cria a
 * entrevista de saída (link sem login). Usado pelo processo e pelo
 * desligamento direto.
 */
export async function concludeTermination(params: {
  orgId: string
  personId: string
  actorId: string
  requestId: string | null
  reasonCategory: string
  reasonText: string | null
  hadPriorConversation: boolean
  agreesWithLeadership: string | null
  lastUnitLabel: string | null
  leaderName: string | null
}): Promise<{ terminationId: string }> {
  const db = createAdminClient()
  const now = new Date().toISOString()
  const today = now.slice(0, 10)

  const { data: profiles } = await db.from('staff_profiles').select('id, user_id')
    .eq('organization_id', params.orgId).eq('person_id', params.personId)
  const profileRows = profiles ?? []
  const userIds = profileRows.map(p => p.user_id).filter((id): id is string => !!id)

  if (userIds.length > 0) {
    await db.from('organization_users').update({ active: false, updated_at: now })
      .eq('organization_id', params.orgId).in('user_id', userIds)
    await db.from('school_leaders').delete().eq('organization_id', params.orgId).in('user_id', userIds)
    await db.from('ministry_leaders').delete().eq('organization_id', params.orgId).in('user_id', userIds)
  }
  if (profileRows.length > 0) {
    await db.from('staff_profiles').update({ active: false, left_at: today }).in('id', profileRows.map(p => p.id))
  }
  const units = await getServingUnits(params.orgId, params.personId)
  const schoolIds = units.filter(u => u.type === 'school').map(u => u.id)
  const ministryIds = units.filter(u => u.type === 'ministry').map(u => u.id)
  if (schoolIds.length > 0) {
    await db.from('school_staff').update({ active: false }).eq('person_id', params.personId).in('school_id', schoolIds)
  }
  if (ministryIds.length > 0) {
    await db.from('ministry_members').update({ active: false, left_at: today }).eq('person_id', params.personId).in('ministry_id', ministryIds)
  }
  // Fecha o período de obreiro no histórico (reconhece o ex-obreiro se voltar).
  await db.from('person_status_history').update({ ended_at: now })
    .eq('person_id', params.personId).eq('status', 'obreiro').is('ended_at', null)

  const { data: termination, error } = await db.from('staff_terminations').insert({
    organization_id: params.orgId,
    person_id: params.personId,
    staff_profile_id: profileRows[0]?.id ?? null,
    terminated_by: params.actorId,
    reason_category: params.reasonCategory,
    reason_text: params.reasonText,
    had_prior_conversation: params.hadPriorConversation,
    agrees_with_leadership: params.agreesWithLeadership,
    last_unit_label: params.lastUnitLabel ?? (units.map(u => u.name).join(', ') || null),
    leader_name: params.leaderName,
    retained_until: computeRetainedUntil(),
    request_id: params.requestId,
  }).select('id').single()
  if (error || !termination) throw new Error(error?.message ?? 'Não foi possível registrar o desligamento.')

  await db.from('staff_exit_interviews').insert({
    organization_id: params.orgId,
    termination_id: termination.id,
    person_id: params.personId,
    token: randomBytes(18).toString('hex'),
  })

  if (params.requestId) {
    await db.from('staff_termination_requests')
      .update({ status: 'concluido', termination_id: termination.id, updated_at: now })
      .eq('id', params.requestId)
  }
  return { terminationId: termination.id }
}
