import { createAdminClient } from '@/lib/supabase/admin'
import {
  concludeTermination, releaseRoomAllocations, getTerminationStatus, TERMINATED_LOCK_ERROR,
} from './termination'
import { TERMINATION_REASON_LABELS } from './terminationPolicy'
import {
  REQUEST_KIND_LABEL, LEAVE_STATUS_LABEL, maxLeaveEnd, todayIso, daysUntil,
  type LeaveKind, type LeaveStatus,
} from './leavePolicy'

// Afastamento temporário e desligamento temporário de obreiro (migration 176).
// O pedido é o mesmo do desligamento (staff_termination_requests com `kind`):
// obreiro envia ou líder inicia → OK do líder → DH conclui. Na conclusão,
// em vez de concludeTermination, entra aqui (startLeave).
//
//   desligamento_temporario — sem taxa (staff_profiles.active = false tira da
//     geração mensal da regra "obreiro"), sem termos, login só consulta (papel
//     base, sem extras), sai da hospedagem/unidades/lideranças. O snapshot
//     guarda tudo e o retorno no prazo devolve. Vencido: o cron converte em
//     desligamento definitivo (concludeTermination) → volta só readmitindo.
//   afastamento — continua ligado: perfil ativo (taxa continua), acesso,
//     termos, equipe e liderança; quarto opcional. Vencido: pendência do DH
//     (retorno, prorrogação de até 3 meses ou desligamento definitivo).

type Admin = ReturnType<typeof createAdminClient>

export type StaffLeave = {
  id: string
  personId: string
  personName: string
  kind: LeaveKind
  kindLabel: string
  status: LeaveStatus
  statusLabel: string
  startsOn: string
  endsOn: string
  daysLeft: number
  keepRoom: boolean
  reasonLabel: string | null
  reasonText: string | null
  unitsLabel: string | null
  extensionsCount: number
  reminderSentAt: string | null
  requestId: string | null
  createdBy: string | null
}

type LeaveRow = {
  id: string; person_id: string; kind: LeaveKind; status: LeaveStatus; starts_on: string; ends_on: string
  keep_room: boolean; reason_category: string | null; reason_text: string | null; snapshot: Snapshot | null
  extensions: unknown[] | null; reminder_sent_at: string | null; request_id: string | null; created_by: string | null
  people: { full_name: string } | null
}

/** O que o desligamento temporário desfez — devolvido no retorno. */
type Snapshot = {
  orgUsers?: { id: string; role_id: string; extra_roles: unknown }[]
  schoolStaffIds?: string[]
  ministryMemberIds?: string[]
  schoolLeaders?: { school_id: string; user_id: string }[]
  ministryLeaders?: { ministry_id: string; user_id: string }[]
  unitsLabel?: string | null
}

const LEAVE_COLUMNS = 'id, person_id, kind, status, starts_on, ends_on, keep_room, reason_category, reason_text, snapshot, extensions, reminder_sent_at, request_id, created_by, people(full_name)'
const OPEN_STATUSES: LeaveStatus[] = ['ativo', 'vencido']

function mapLeave(r: LeaveRow): StaffLeave {
  return {
    id: r.id,
    personId: r.person_id,
    personName: r.people?.full_name ?? '—',
    kind: r.kind,
    kindLabel: REQUEST_KIND_LABEL[r.kind],
    status: r.status,
    statusLabel: LEAVE_STATUS_LABEL[r.status],
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    daysLeft: daysUntil(r.ends_on),
    keepRoom: r.keep_room,
    reasonLabel: r.reason_category ? TERMINATION_REASON_LABELS[r.reason_category] ?? r.reason_category : null,
    reasonText: r.reason_text,
    unitsLabel: r.snapshot?.unitsLabel ?? null,
    extensionsCount: (r.extensions ?? []).length,
    reminderSentAt: r.reminder_sent_at,
    requestId: r.request_id,
    createdBy: r.created_by,
  }
}

export async function getOpenLeave(orgId: string, personId: string): Promise<StaffLeave | null> {
  const { data } = await createAdminClient().from('staff_leaves').select(LEAVE_COLUMNS)
    .eq('organization_id', orgId).eq('person_id', personId).in('status', OPEN_STATUSES).maybeSingle()
  return data ? mapLeave(data as unknown as LeaveRow) : null
}

/** Afastamentos e desligamentos temporários em aberto na base (/processos), vencidos primeiro. */
export async function getOpenLeaves(orgId: string): Promise<StaffLeave[]> {
  const { data } = await createAdminClient().from('staff_leaves').select(LEAVE_COLUMNS)
    .eq('organization_id', orgId).in('status', OPEN_STATUSES).order('ends_on', { ascending: true })
  return ((data ?? []) as unknown as LeaveRow[]).map(mapLeave)
    .sort((a, b) => Number(b.status === 'vencido') - Number(a.status === 'vencido'))
}

/** Períodos abertos por pessoa (selo "Afastado até…" no Quadro de Obreiros). */
export async function getOpenLeavesByPerson(orgId: string, personIds: string[]): Promise<Map<string, StaffLeave>> {
  if (personIds.length === 0) return new Map()
  const { data } = await createAdminClient().from('staff_leaves').select(LEAVE_COLUMNS)
    .eq('organization_id', orgId).in('status', OPEN_STATUSES).in('person_id', personIds)
  return new Map(((data ?? []) as unknown as LeaveRow[]).map(r => [r.person_id, mapLeave(r)]))
}

export type LinkStatus = 'ativo' | 'afastado' | 'desligado_temporario' | 'desligado' | 'sem_vinculo'

/** Situação do vínculo de obreiro com a base. */
export async function getStaffLinkStatus(orgId: string, personId: string): Promise<{ status: LinkStatus; leave: StaffLeave | null }> {
  const db = createAdminClient()
  const [leave, termination, { count: activeProfiles }] = await Promise.all([
    getOpenLeave(orgId, personId),
    getTerminationStatus(orgId, personId),
    db.from('staff_profiles').select('id', { count: 'exact', head: true })
      .eq('organization_id', orgId).eq('person_id', personId).eq('active', true),
  ])
  if (leave) return { status: leave.kind === 'afastamento' ? 'afastado' : 'desligado_temporario', leave }
  if (termination.currentlyTerminated) return { status: 'desligado', leave: null }
  return { status: (activeProfiles ?? 0) > 0 ? 'ativo' : 'sem_vinculo', leave: null }
}

/**
 * Portão dos termos de obreiro ligado (termo de ligação, comprovantes de
 * endereço/residência — ainda a construir): só quem está ativo ou afastado.
 */
export function canIssueLinkTerms(status: LinkStatus): boolean {
  return status === 'ativo' || status === 'afastado'
}

export const TEMP_LOCK_ERROR =
  'Essa pessoa está em desligamento temporário — o cadastro fica só para consulta. Para ela voltar, use "Registrar retorno" na aba Acesso.'

/**
 * Trava de servidor das ações que mudam a situação da pessoa (função,
 * liderança, acesso, carteirinha): desligada ou em desligamento temporário.
 */
export async function getStaffLockError(orgId: string, personId: string): Promise<string | null> {
  const { status } = await getStaffLinkStatus(orgId, personId)
  if (status === 'desligado_temporario') return TEMP_LOCK_ERROR
  if (status === 'desligado') return TERMINATED_LOCK_ERROR
  return null
}

async function closeHistory(db: Admin, personId: string, status: string, now: string) {
  await db.from('person_status_history').update({ ended_at: now })
    .eq('person_id', personId).eq('status', status).is('ended_at', null)
}

/** Valida a data de fim: entre hoje e 3 meses a partir de `from`. */
export function validateLeaveEnd(endsOn: string | null | undefined, from: string = todayIso()): string | null {
  if (!endsOn || !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return 'Informe até quando vai o período.'
  if (endsOn < todayIso()) return 'A data de fim não pode ser no passado.'
  if (endsOn > maxLeaveEnd(from)) return 'O período vai até 3 meses.'
  return null
}

/** DH conclui um pedido de afastamento/desligamento temporário. */
export async function startLeave(params: {
  orgId: string
  personId: string
  actorId: string
  requestId: string | null
  kind: LeaveKind
  endsOn: string
  keepRoom: boolean
  reasonCategory: string | null
  reasonText: string | null
}): Promise<{ leaveId: string }> {
  const endError = validateLeaveEnd(params.endsOn)
  if (endError) throw new Error(endError)
  const db = createAdminClient()
  const now = new Date().toISOString()
  const today = todayIso()
  if (await getOpenLeave(params.orgId, params.personId)) throw new Error('Essa pessoa já tem um afastamento ou desligamento temporário em andamento.')

  const { data: profiles } = await db.from('staff_profiles').select('id, user_id')
    .eq('organization_id', params.orgId).eq('person_id', params.personId)
  const profileRows = profiles ?? []
  const userIds = profileRows.map(p => p.user_id).filter((id): id is string => !!id)
  let snapshot: Snapshot = {}

  if (params.kind === 'desligamento_temporario') {
    const [{ data: orgUsers }, { data: schoolStaff }, { data: members }, { data: sLeaders }, { data: mLeaders }, { data: baseRole }] = await Promise.all([
      userIds.length ? db.from('organization_users').select('id, role_id, extra_roles').eq('organization_id', params.orgId).in('user_id', userIds) : Promise.resolve({ data: [] }),
      db.from('school_staff').select('id, school_id, schools!inner(name, organization_id)')
        .eq('person_id', params.personId).eq('active', true).eq('schools.organization_id', params.orgId),
      db.from('ministry_members').select('id, ministry_id, ministries!inner(name, organization_id)')
        .eq('person_id', params.personId).eq('active', true).eq('ministries.organization_id', params.orgId),
      userIds.length ? db.from('school_leaders').select('school_id, user_id').eq('organization_id', params.orgId).in('user_id', userIds) : Promise.resolve({ data: [] }),
      userIds.length ? db.from('ministry_leaders').select('ministry_id, user_id').eq('organization_id', params.orgId).in('user_id', userIds) : Promise.resolve({ data: [] }),
      db.from('roles').select('id').eq('name', 'obreiro_ministerio').maybeSingle(),
    ])
    const ss = (schoolStaff ?? []) as unknown as { id: string; schools: { name: string } }[]
    const mm = (members ?? []) as unknown as { id: string; ministries: { name: string } }[]
    snapshot = {
      orgUsers: (orgUsers ?? []) as Snapshot['orgUsers'],
      schoolStaffIds: ss.map(r => r.id),
      ministryMemberIds: mm.map(r => r.id),
      schoolLeaders: (sLeaders ?? []) as Snapshot['schoolLeaders'],
      ministryLeaders: (mLeaders ?? []) as Snapshot['ministryLeaders'],
      unitsLabel: [...ss.map(r => r.schools.name), ...mm.map(r => r.ministries.name)].join(', ') || null,
    }

    // Login só consulta: papel base de obreiro, sem acúmulos.
    if (snapshot.orgUsers!.length > 0 && baseRole) {
      await db.from('organization_users').update({ role_id: baseRole.id, extra_roles: [], updated_at: now })
        .in('id', snapshot.orgUsers!.map(o => o.id))
    }
    if (userIds.length > 0) {
      await db.from('school_leaders').delete().eq('organization_id', params.orgId).in('user_id', userIds)
      await db.from('ministry_leaders').delete().eq('organization_id', params.orgId).in('user_id', userIds)
    }
    // Perfil inativo = fora da geração mensal da taxa de ligação e carteirinha sem vínculo.
    if (profileRows.length > 0) {
      await db.from('staff_profiles').update({ active: false, left_at: today, updated_at: now }).in('id', profileRows.map(p => p.id))
    }
    if (snapshot.schoolStaffIds!.length > 0) {
      await db.from('school_staff').update({ active: false }).in('id', snapshot.schoolStaffIds!)
    }
    if (snapshot.ministryMemberIds!.length > 0) {
      await db.from('ministry_members').update({ active: false, left_at: today }).in('id', snapshot.ministryMemberIds!)
    }
    await releaseRoomAllocations(db, params.orgId, params.personId, now, today, 'Desligamento temporário')
    await closeHistory(db, params.personId, 'obreiro', now)
    await db.from('person_status_history').insert({ person_id: params.personId, status: 'desligado_temporario', started_at: now, created_by: params.actorId })
  } else {
    if (!params.keepRoom) await releaseRoomAllocations(db, params.orgId, params.personId, now, today, 'Afastamento')
    await db.from('person_status_history').insert({ person_id: params.personId, status: 'afastado', started_at: now, created_by: params.actorId })
  }

  const { data: leave, error } = await db.from('staff_leaves').insert({
    organization_id: params.orgId,
    person_id: params.personId,
    staff_profile_id: profileRows[0]?.id ?? null,
    request_id: params.requestId,
    kind: params.kind,
    starts_on: today,
    ends_on: params.endsOn,
    keep_room: params.kind === 'afastamento' ? params.keepRoom : false,
    snapshot,
    reason_category: params.reasonCategory,
    reason_text: params.reasonText,
    created_by: params.actorId,
  }).select('id').single()
  if (error || !leave) throw new Error(error?.message ?? 'Não foi possível registrar o período.')

  if (params.requestId) {
    await db.from('staff_termination_requests').update({ status: 'concluido', updated_at: now }).eq('id', params.requestId)
  }
  return { leaveId: leave.id }
}

async function getLeaveRow(db: Admin, orgId: string, leaveId: string): Promise<LeaveRow | null> {
  const { data } = await db.from('staff_leaves').select(LEAVE_COLUMNS).eq('organization_id', orgId).eq('id', leaveId).maybeSingle()
  return data as unknown as LeaveRow | null
}

/** DH registra a volta: afastamento só encerra; temporário devolve papel, unidades e lideranças. */
export async function registerReturn(orgId: string, leaveId: string, actorId: string): Promise<void> {
  const db = createAdminClient()
  const row = await getLeaveRow(db, orgId, leaveId)
  if (!row || !OPEN_STATUSES.includes(row.status)) throw new Error('Esse período não está mais em andamento.')
  const now = new Date().toISOString()

  if (row.kind === 'desligamento_temporario') {
    const snap = row.snapshot ?? {}
    await Promise.all((snap.orgUsers ?? []).map(o => db.from('organization_users')
      .update({ role_id: o.role_id, extra_roles: o.extra_roles ?? [], active: true, updated_at: now }).eq('id', o.id)))
    await db.from('staff_profiles').update({ active: true, left_at: null, updated_at: now })
      .eq('organization_id', orgId).eq('person_id', row.person_id)
    if (snap.schoolStaffIds?.length) await db.from('school_staff').update({ active: true }).in('id', snap.schoolStaffIds)
    if (snap.ministryMemberIds?.length) await db.from('ministry_members').update({ active: true, left_at: null }).in('id', snap.ministryMemberIds)
    if (snap.schoolLeaders?.length) {
      await db.from('school_leaders').upsert(snap.schoolLeaders.map(l => ({ ...l, organization_id: orgId })), { onConflict: 'school_id,user_id', ignoreDuplicates: true })
    }
    if (snap.ministryLeaders?.length) {
      await db.from('ministry_leaders').upsert(snap.ministryLeaders.map(l => ({ ...l, organization_id: orgId })), { onConflict: 'ministry_id,user_id', ignoreDuplicates: true })
    }
    await closeHistory(db, row.person_id, 'desligado_temporario', now)
    await db.from('person_status_history').insert({ person_id: row.person_id, status: 'obreiro', started_at: now, created_by: actorId })
  } else {
    await closeHistory(db, row.person_id, 'afastado', now)
  }

  await db.from('staff_leaves').update({ status: 'retornou', returned_at: now, returned_by: actorId, updated_at: now }).eq('id', leaveId)
}

/** DH prorroga o afastamento: até 3 meses a partir do fim atual (ou de hoje, se já venceu). */
export async function extendLeave(orgId: string, leaveId: string, actorId: string, newEnd: string): Promise<void> {
  const db = createAdminClient()
  const row = await getLeaveRow(db, orgId, leaveId)
  if (!row || !OPEN_STATUSES.includes(row.status)) throw new Error('Esse período não está mais em andamento.')
  if (row.kind !== 'afastamento') throw new Error('Só o afastamento pode ser prorrogado — o desligamento temporário vai até 3 meses.')
  const base = row.ends_on > todayIso() ? row.ends_on : todayIso()
  const endError = validateLeaveEnd(newEnd, base)
  if (endError) throw new Error(endError)
  if (newEnd <= row.ends_on) throw new Error('A nova data tem que ser depois do fim atual.')
  const now = new Date().toISOString()
  await db.from('staff_leaves').update({
    status: 'ativo',
    ends_on: newEnd,
    reminder_sent_at: null,
    expired_at: null,
    extensions: [...(row.extensions ?? []), { from: row.ends_on, to: newEnd, by: actorId, at: now }],
    updated_at: now,
  }).eq('id', leaveId)
}

/**
 * Encerra o período com desligamento definitivo (DH no afastamento; cron no
 * temporário vencido). Reusa concludeTermination — termo, entrevista de
 * saída, login encerrado e a trava de "desligado".
 */
export async function endLeaveWithTermination(orgId: string, leaveId: string, actorId: string | null, reason?: string | null): Promise<{ terminationId: string }> {
  const db = createAdminClient()
  const row = await getLeaveRow(db, orgId, leaveId)
  if (!row || !OPEN_STATUSES.includes(row.status)) throw new Error('Esse período não está mais em andamento.')
  const now = new Date().toISOString()
  const converted = row.kind === 'desligamento_temporario'
  const kindNote = converted
    ? `Desligamento temporário iniciado em ${row.starts_on.split('-').reverse().join('/')} não teve retorno no prazo.`
    : `Encerrado durante o afastamento iniciado em ${row.starts_on.split('-').reverse().join('/')}.`
  const { terminationId } = await concludeTermination({
    orgId,
    personId: row.person_id,
    actorId: actorId ?? row.created_by ?? null,
    requestId: row.request_id,
    reasonCategory: row.reason_category ?? 'outro',
    reasonText: [row.reason_text, kindNote, reason && `Obs. do DH: ${reason}`].filter(Boolean).join('\n'),
    hadPriorConversation: true,
    agreesWithLeadership: null,
    lastUnitLabel: row.snapshot?.unitsLabel ?? null,
    leaderName: null,
  })
  await closeHistory(db, row.person_id, converted ? 'desligado_temporario' : 'afastado', now)
  await db.from('staff_leaves').update({
    status: converted ? 'convertido' : 'encerrado', termination_id: terminationId, expired_at: converted ? now : null, updated_at: now,
  }).eq('id', leaveId)
  return { terminationId }
}
