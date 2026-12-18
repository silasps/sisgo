import { randomBytes } from 'crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import type { UnitRef } from '@/lib/staff-loans'
import {
  computeRetainedUntil, TERMINATION_REASON_LABELS, OPEN_TERMINATION_STATUSES, TERMINATION_STATUS_LABEL, MAX_VERIFY_ATTEMPTS,
  type TerminationStatus,
} from './terminationPolicy'
export { OPEN_TERMINATION_STATUSES, TERMINATION_STATUS_LABEL, AGREES_LABEL, DECLARATION_TEXT, type TerminationStatus } from './terminationPolicy'
import { getPersonFinanceSummary } from '@/lib/finance/personFinanceStatus'
import { REQUEST_KIND_LABEL, type RequestKind } from './leavePolicy'

// Processo de desligamento de obreiro (migration 175):
//   obreiro envia o formulário (Configurações da conta) → líder dá o OK →
//   DH conclui (revoga acesso, tira das unidades/lideranças, libera o quarto
//   na Hospedagem, gera termo e a entrevista de saída). O líder também pode iniciar: aí o obreiro recebe o
//   aviso, envia o formulário e o pedido vai direto pro DH. O DH também pode
//   iniciar e mandar um link (/desligamento/[token], migration 180): a pessoa
//   preenche sem login, responde a entrevista de saída em seguida e o pedido
//   vai direto pro DH concluir.
// Sem assinatura presencial — o envio do formulário com a declaração aceita
// é a formalização. O desligamento direto do DH (sem formulário) continua
// existindo para casos excepcionais e usa o mesmo concludeTermination.

type Admin = ReturnType<typeof createAdminClient>

export type TerminationRequest = {
  id: string
  personId: string
  personName: string
  /** dh = o DH iniciou e mandou o link do formulário (migration 180). */
  origin: 'obreiro' | 'lider' | 'dh'
  status: TerminationStatus
  statusLabel: string
  /** Link público do formulário (/desligamento/[token]) enquanto aguardando_formulario. */
  formToken: string | null
  /** Link travado por tentativas erradas de CPF/data de nascimento (migration 181). */
  formLocked: boolean
  /** A ficha tem CPF ou data de nascimento (o link pessoal só funciona com um deles). */
  canVerifyIdentity: boolean
  /** Telefone/WhatsApp principal (pra mandar o link). Só em aguardando_formulario. */
  personPhone: string | null
  /** definitivo, desligamento_temporario ou afastamento (migration 176). */
  kind: RequestKind
  kindLabel: string
  leaveEndsOn: string | null
  keepRoom: boolean | null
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

const REQUEST_COLUMNS = 'id, person_id, origin, status, kind, leave_ends_on, keep_room, school_id, ministry_id, reason_category, reason_text, talked_to_leader, agrees_with_leadership, desired_last_day, declaration_accepted, form_token, form_verify_attempts, form_submitted_at, form_submitted_by, leader_reviewed_at, leader_reviewed_by, leader_notes, requested_by, created_at, people(full_name), schools(name), ministries(name)'

type RequestRow = {
  id: string; person_id: string; origin: 'obreiro' | 'lider' | 'dh'; status: TerminationStatus
  form_token: string | null; form_verify_attempts: number
  kind: RequestKind; leave_ends_on: string | null; keep_room: boolean | null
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

/** Pra quem ainda vai receber o link: telefone e se dá pra confirmar a identidade. */
async function linkInfo(db: Admin, personIds: string[]): Promise<Map<string, { phone: string | null; canVerify: boolean }>> {
  const out = new Map<string, { phone: string | null; canVerify: boolean }>()
  if (!personIds.length) return out
  const [{ data: contacts }, { data: docs }, { data: people }] = await Promise.all([
    db.from('person_contacts').select('person_id, type, value, is_primary').in('person_id', personIds).in('type', ['whatsapp', 'phone']),
    db.from('person_documents').select('person_id').in('person_id', personIds).eq('type', 'cpf'),
    db.from('people').select('id, birth_date').in('id', personIds),
  ])
  const withCpf = new Set(((docs ?? []) as { person_id: string }[]).map(d => d.person_id))
  for (const id of personIds) {
    const list = ((contacts ?? []) as { person_id: string; type: string; value: string; is_primary: boolean }[]).filter(c => c.person_id === id)
    const phone = (list.find(c => c.type === 'whatsapp') ?? list.find(c => c.is_primary) ?? list[0])?.value ?? null
    const birth = ((people ?? []) as { id: string; birth_date: string | null }[]).find(p => p.id === id)?.birth_date
    out.set(id, { phone, canVerify: withCpf.has(id) || !!birth })
  }
  return out
}

async function mapRequests(db: Admin, rows: RequestRow[]): Promise<TerminationRequest[]> {
  const [names, links] = await Promise.all([
    userNames(db, rows.flatMap(r => [r.form_submitted_by, r.leader_reviewed_by, r.requested_by])),
    linkInfo(db, [...new Set(rows.filter(r => r.status === 'aguardando_formulario').map(r => r.person_id))]),
  ])
  return rows.map(r => ({
    id: r.id,
    personId: r.person_id,
    personName: r.people?.full_name ?? '—',
    origin: r.origin,
    status: r.status,
    statusLabel: TERMINATION_STATUS_LABEL[r.status],
    formToken: r.form_token,
    formLocked: (r.form_verify_attempts ?? 0) >= MAX_VERIFY_ATTEMPTS,
    canVerifyIdentity: links.get(r.person_id)?.canVerify ?? false,
    personPhone: links.get(r.person_id)?.phone ?? null,
    kind: r.kind ?? 'definitivo',
    kindLabel: REQUEST_KIND_LABEL[r.kind ?? 'definitivo'],
    leaveEndsOn: r.leave_ends_on,
    keepRoom: r.keep_room,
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

export type PastTermination = { id: string; date: string; reasonLabel: string }

/**
 * Termos de desligamento da pessoa (mais recente primeiro) e se ela está
 * desligada agora — tem termo e nenhum perfil de obreiro ativo (se voltou a
 * servir depois, o termo antigo fica só como histórico).
 */
export async function getTerminationStatus(orgId: string, personId: string): Promise<{ terminations: PastTermination[]; currentlyTerminated: boolean }> {
  const db = createAdminClient()
  const [{ data: rows }, { count: activeProfiles }, { count: openLeaves }] = await Promise.all([
    db.from('staff_terminations').select('id, created_at, reason_category')
      .eq('organization_id', orgId).eq('person_id', personId).order('created_at', { ascending: false }),
    db.from('staff_profiles').select('id', { count: 'exact', head: true })
      .eq('organization_id', orgId).eq('person_id', personId).eq('active', true),
    // Em desligamento temporário o perfil fica inativo, mas não é desligado
    // (ainda pode voltar) — mesmo se tiver um termo antigo de outra época.
    db.from('staff_leaves').select('id', { count: 'exact', head: true })
      .eq('organization_id', orgId).eq('person_id', personId).in('status', ['ativo', 'vencido']),
  ])
  const terminations = (rows ?? []).map(r => ({
    id: r.id as string,
    date: new Date(r.created_at as string).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo' }),
    reasonLabel: TERMINATION_REASON_LABELS[r.reason_category as string] ?? (r.reason_category as string),
  }))
  return { terminations, currentlyTerminated: terminations.length > 0 && (activeProfiles ?? 0) === 0 && (openLeaves ?? 0) === 0 }
}

// Desligada = registro só de consulta (padrão de RH: o colaborador inativo
// não recebe função, liderança, acesso nem crachá). O único caminho de volta
// é a readmissão — formulário de obreiro → aprovação do DH
// (finalizarObreiro reativa login e perfil). As actions checam isto no
// servidor também, não só escondem o botão.
export const TERMINATED_LOCK_ERROR =
  'Essa pessoa foi desligada — o cadastro fica só para consulta. Para ela voltar a servir, use "Readmitir" na aba Acesso.'

export async function isCurrentlyTerminated(orgId: string, personId: string): Promise<boolean> {
  return (await getTerminationStatus(orgId, personId)).currentlyTerminated
}

const LEADER_ROLE_LABELS: Record<string, string> = {
  admin_base: 'Administração da base',
  lider_base: 'Líder da base',
  lider_eted: 'Líder de escola',
  lider_ministerio: 'Líder de ministério',
}

export type LeaderOption = { userId: string; name: string; detail: string; leadsPersonUnit: boolean }

/**
 * Líderes da base para o campo "Nome do líder" do desligamento direto: quem
 * tem papel de liderança (principal ou acumulado) ou lidera/colidera alguma
 * escola ou ministério. Os líderes das unidades onde a pessoa serve vêm
 * primeiro. A própria pessoa fica de fora.
 */
export async function getLeaderOptions(orgId: string, personId: string): Promise<LeaderOption[]> {
  const db = createAdminClient()
  const [units, { data: orgUsers }, { data: sl }, { data: ml }, { data: selfProfiles }] = await Promise.all([
    getServingUnits(orgId, personId),
    db.from('organization_users').select('user_id, extra_roles, roles(name)').eq('organization_id', orgId).eq('active', true),
    db.from('school_leaders').select('user_id, school_id, schools(name)').eq('organization_id', orgId),
    db.from('ministry_leaders').select('user_id, ministry_id, ministries(name)').eq('organization_id', orgId),
    db.from('staff_profiles').select('user_id').eq('organization_id', orgId).eq('person_id', personId),
  ])
  const selfIds = new Set((selfProfiles ?? []).map(p => p.user_id))
  const servingUnitIds = new Set(units.map(u => u.id))
  const activeIds = new Set<string>()
  const byUser = new Map<string, { roles: string[]; units: string[]; leadsPersonUnit: boolean }>()
  const entry = (userId: string) => {
    let e = byUser.get(userId)
    if (!e) { e = { roles: [], units: [], leadsPersonUnit: false }; byUser.set(userId, e) }
    return e
  }

  for (const ou of (orgUsers ?? []) as unknown as { user_id: string; extra_roles: string[] | null; roles: { name: string } | null }[]) {
    if (!ou.user_id || selfIds.has(ou.user_id)) continue
    activeIds.add(ou.user_id)
    const roles = [...new Set([ou.roles?.name, ...(ou.extra_roles ?? [])])].filter((r): r is string => !!r && r in LEADER_ROLE_LABELS)
    if (roles.length > 0) entry(ou.user_id).roles.push(...roles)
  }
  const unitRows = [
    ...((sl ?? []) as unknown as { user_id: string; school_id: string; schools: { name: string } | null }[])
      .map(r => ({ userId: r.user_id, unitId: r.school_id, name: r.schools?.name })),
    ...((ml ?? []) as unknown as { user_id: string; ministry_id: string; ministries: { name: string } | null }[])
      .map(r => ({ userId: r.user_id, unitId: r.ministry_id, name: r.ministries?.name })),
  ]
  for (const r of unitRows) {
    if (!activeIds.has(r.userId) || !r.name) continue
    const e = entry(r.userId)
    if (!e.units.includes(r.name)) e.units.push(r.name)
    if (servingUnitIds.has(r.unitId)) e.leadsPersonUnit = true
  }
  if (byUser.size === 0) return []

  const userIds = [...byUser.keys()]
  const { data: profiles } = await db.from('staff_profiles').select('user_id, people(full_name)')
    .eq('organization_id', orgId).in('user_id', userIds)
  const names = new Map<string, string>()
  for (const p of (profiles ?? []) as unknown as { user_id: string; people: { full_name: string } | null }[]) {
    // Login ligado a mais de um cadastro de pessoa: fica o nome mais completo.
    const name = p.people?.full_name
    if (name && name.length > (names.get(p.user_id)?.length ?? 0)) names.set(p.user_id, name)
  }
  const missing = userIds.filter(id => !names.has(id))
  if (missing.length > 0) for (const [id, name] of await userNames(db, missing)) names.set(id, name)

  return userIds
    .map(userId => {
      const e = byUser.get(userId)!
      const detail = e.units.length > 0
        ? `Lidera ${e.units.join(', ')}`
        : e.roles.map(r => LEADER_ROLE_LABELS[r]).join(' · ')
      return { userId, name: names.get(userId) ?? '—', detail, leadsPersonUnit: e.leadsPersonUnit }
    })
    .sort((a, b) => Number(b.leadsPersonUnit) - Number(a.leadsPersonUnit) || a.name.localeCompare(b.name, 'pt-BR'))
}

export type TerminationChecklist = {
  financePending: boolean
  financeLabel: string | null
  activeRoom: string | null
  units: string[]
  leaderships: string[]
}

/**
 * O que o DH precisa saber antes de concluir: financeiro em aberto é
 * pendência de verdade (não bloqueia); quarto, unidades e lideranças são
 * desfeitos sozinhos pelo concludeTermination — aparecem só como aviso.
 */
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
 * Desligamento em cascata também na Hospedagem: estadia em andamento (já
 * começou, com ou sem check-in formal) vira check-out hoje; reserva que
 * ainda não começou é cancelada. A cama volta a ficar livre se ninguém mais
 * estiver alocado nela; quarto inteiro, se não sobrar outra alocação ativa.
 */
export async function releaseRoomAllocations(db: Admin, orgId: string, personId: string, now: string, today: string, reasonLabel = 'Desligamento') {
  const { data } = await db.from('room_allocations').select('id, room_id, bed_id, status, check_in, notes')
    .eq('organization_id', orgId).eq('person_id', personId).in('status', ['confirmada', 'checkin'])
  const rows = (data ?? []) as { id: string; room_id: string; bed_id: string | null; status: string; check_in: string; notes: string | null }[]
  if (rows.length === 0) return

  const started = rows.filter(r => r.status === 'checkin' || r.check_in <= today)
  const future = rows.filter(r => !started.includes(r))
  if (started.length > 0) {
    await db.from('room_allocations').update({ status: 'checkout', actual_check_out: today, updated_at: now })
      .in('id', started.map(r => r.id))
  }
  await Promise.all(future.map(r => db.from('room_allocations').update({
    status: 'cancelada',
    notes: r.notes ? `${r.notes}\n[Cancelado] ${reasonLabel}` : `[Cancelado] ${reasonLabel}`,
    updated_at: now,
  }).eq('id', r.id)))

  const stillActive = (column: 'bed_id' | 'room_id', id: string) => db.from('room_allocations')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', orgId).eq(column, id).in('status', ['confirmada', 'checkin'])
  const bedIds = [...new Set(rows.map(r => r.bed_id).filter((id): id is string => !!id))]
  const wholeRoomIds = [...new Set(rows.filter(r => !r.bed_id).map(r => r.room_id))]
  await Promise.all([
    ...bedIds.map(async bedId => {
      const { count } = await stillActive('bed_id', bedId)
      if ((count ?? 0) === 0) {
        await db.from('beds').update({ status: 'disponivel', updated_at: now }).eq('id', bedId).eq('organization_id', orgId)
      }
    }),
    ...wholeRoomIds.map(async roomId => {
      const { count } = await stillActive('room_id', roomId)
      if ((count ?? 0) === 0) {
        await db.from('beds').update({ status: 'disponivel', updated_at: now })
          .eq('room_id', roomId).eq('organization_id', orgId).in('status', ['ocupada', 'reservada'])
      }
    }),
  ])
}

/**
 * Conclui o desligamento (DH): revoga o acesso, tira a pessoa das escolas,
 * ministérios e lideranças, libera o quarto/cama na Hospedagem, registra o
 * termo (staff_terminations) e cria a entrevista de saída (link sem login). Usado pelo processo e pelo
 * desligamento direto.
 */
export async function concludeTermination(params: {
  orgId: string
  personId: string
  /** null = automático (cron: desligamento temporário vencido sem DH à mão). */
  actorId: string | null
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
  await releaseRoomAllocations(db, params.orgId, params.personId, now, today)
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

  // Quem preencheu pelo link já tem a entrevista (nasceu junto com o
  // formulário, migration 180): só liga ao desligamento.
  const { data: linkedInterview } = params.requestId
    ? await db.from('staff_exit_interviews').select('id').eq('request_id', params.requestId).maybeSingle()
    : { data: null }
  if (linkedInterview) {
    await db.from('staff_exit_interviews').update({ termination_id: termination.id }).eq('id', linkedInterview.id)
  } else {
    await db.from('staff_exit_interviews').insert({
      organization_id: params.orgId,
      termination_id: termination.id,
      person_id: params.personId,
      request_id: params.requestId,
      token: randomBytes(18).toString('hex'),
    })
  }

  if (params.requestId) {
    await db.from('staff_termination_requests')
      .update({ status: 'concluido', termination_id: termination.id, updated_at: now })
      .eq('id', params.requestId)
  }
  return { terminationId: termination.id }
}
