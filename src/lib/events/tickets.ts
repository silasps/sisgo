import { randomBytes } from 'crypto'
import type { createAdminClient } from '@/lib/supabase/admin'
import type { FormConfig } from '@/lib/school/formConfig'
import { normalizeEventForm, readEventData, ageOn, type CheckinMode } from '@/lib/school/eventForm'
import { todayIso } from '@/lib/staff/leavePolicy'

type AdminClient = ReturnType<typeof createAdminClient>

// Ingresso com QR Code de evento (migration 190). Um ingresso por inscrição
// aceita (cada familiar tem a sua). O QR guarda a URL da página do ingresso,
// então funciona até com a câmera comum do celular: quem é da equipe e está
// logado vê ali o botão de check-in.

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sisgomission.com').replace(/\/$/, '')

export function ticketPageUrl(slug: string, token: string): string {
  return `${SITE}/${slug}/ingresso/${token}`
}

/** PNG servido por /api/ingresso/[token]/qr.png (fora do middleware de login; o Gmail bloqueia imagem data:). */
export function ticketQrImageUrl(token: string): string {
  return `${SITE}/api/ingresso/${token}/qr.png`
}

/** Aceita a URL lida do QR ou o token puro (digitado). */
export function extractTicketToken(code: string): string | null {
  const trimmed = code.trim()
  const fromUrl = trimmed.match(/\/ingresso\/([A-Za-z0-9_-]{12,})/)
  if (fromUrl) return fromUrl[1]
  return /^[A-Za-z0-9_-]{12,}$/.test(trimmed) ? trimmed : null
}

function newToken(): string {
  return randomBytes(18).toString('base64url')
}

export type TicketRow = {
  id: string
  token: string
  class_id: string
  application_id: string
  person_id: string | null
  holder_name: string
  revoked_at: string | null
}

type AppRow = {
  id: string
  person_id: string | null
  status: string
  group_id: string | null
  group_role: string | null
  form_data: Record<string, unknown> | null
}

function appName(app: AppRow): string {
  return ((app.form_data?.s1 as Record<string, string> | undefined)?.nome ?? '').trim()
}

function appEmail(app: AppRow): string {
  return ((app.form_data?.s5 as Record<string, string> | undefined)?.email ?? '').trim().toLowerCase()
}

async function loadEventClass(db: AdminClient, classId: string) {
  const { data } = await db.from('school_classes')
    .select('id, name, starts_at, ends_at, location, form_config, school_id, schools!inner(id, name, school_type, contact_email, contact_phone, organization_id, form_config)')
    .eq('id', classId).maybeSingle()
  if (!data) return null
  const school = data.schools as unknown as { id: string; name: string; school_type: string; contact_email: string | null; contact_phone?: string | null; organization_id: string; form_config: FormConfig | null }
  if (school.school_type !== 'evento') return null
  return { ...data, school }
}

export function checkinModeFor(schoolConfig: FormConfig | null, classConfig: FormConfig | null): CheckinMode {
  const cfg = normalizeEventForm(classConfig?.event_form) ?? normalizeEventForm(schoolConfig?.event_form)
  return cfg?.checkin_mode ?? 'chegada'
}

/** Dia gravado no check-in: o de hoje no modo diário; o de início da turma no modo "só chegada". */
export function checkinDay(mode: CheckinMode, startsAt: string | null): string {
  if (mode === 'diario') return todayIso()
  return startsAt?.slice(0, 10) ?? '2000-01-01'
}

/**
 * Emite (ou reativa) o ingresso de cada inscrição. Só para turma de evento;
 * nas outras não faz nada. Devolve os ingressos dessas inscrições.
 */
export async function issueEventTickets(db: AdminClient, params: { classId: string; applicationIds: string[] }): Promise<TicketRow[]> {
  const ids = [...new Set(params.applicationIds.filter(Boolean))]
  if (ids.length === 0) return []
  const turma = await loadEventClass(db, params.classId)
  if (!turma) return []

  const { data: apps } = await db.from('school_applications')
    .select('id, person_id, status, group_id, group_role, form_data').in('id', ids)
  const appRows = (apps ?? []) as AppRow[]
  const { data: existing } = await db.from('event_tickets')
    .select('id, token, class_id, application_id, person_id, holder_name, revoked_at').in('application_id', ids)
  const byApp = new Map(((existing ?? []) as TicketRow[]).map(t => [t.application_id, t]))

  const personIds = appRows.map(a => a.person_id).filter((v): v is string => !!v)
  const { data: people } = personIds.length
    ? await db.from('people').select('id, full_name').in('id', personIds)
    : { data: [] as { id: string; full_name: string }[] }
  const nameByPerson = new Map((people ?? []).map(p => [p.id, p.full_name]))

  const toInsert = []
  for (const app of appRows) {
    const holder = appName(app) || (app.person_id ? nameByPerson.get(app.person_id) : '') || 'Participante'
    const current = byApp.get(app.id)
    if (current) {
      if (current.revoked_at || current.class_id !== params.classId) {
        await db.from('event_tickets')
          .update({ revoked_at: null, revoked_reason: null, class_id: params.classId, person_id: app.person_id, holder_name: holder })
          .eq('id', current.id)
      }
      continue
    }
    toInsert.push({
      organization_id: turma.school.organization_id,
      class_id: params.classId,
      application_id: app.id,
      person_id: app.person_id,
      holder_name: holder,
      token: newToken(),
    })
  }
  if (toInsert.length) await db.from('event_tickets').insert(toInsert)

  const { data: tickets } = await db.from('event_tickets')
    .select('id, token, class_id, application_id, person_id, holder_name, revoked_at').in('application_id', ids)
  return (tickets ?? []) as TicketRow[]
}

/** Recusa/cancelamento: o QR dessas inscrições passa a dar vermelho no check-in. */
export async function revokeEventTickets(db: AdminClient, applicationIds: string[], reason: string): Promise<void> {
  const ids = applicationIds.filter(Boolean)
  if (ids.length === 0) return
  await db.from('event_tickets')
    .update({ revoked_at: new Date().toISOString(), revoked_reason: reason })
    .in('application_id', ids)
    .is('revoked_at', null)
}

function formatDate(iso: string | null): string {
  if (!iso) return ''
  return new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR')
}

export function eventDatesLabel(startsAt: string | null, endsAt: string | null): string | null {
  if (!startsAt) return null
  const start = formatDate(startsAt)
  const end = formatDate(endsAt)
  return end && end !== start ? `${start} a ${end}` : start
}

/**
 * Emite e manda por e-mail. O responsável recebe os ingressos da família
 * toda; o familiar com e-mail próprio (diferente) recebe também o dele.
 * Best-effort: falha de e-mail não desfaz a aprovação.
 */
export async function issueAndSendEventTickets(
  db: AdminClient,
  params: { slug: string; classId: string; applicationIds: string[]; onlyNotEmailed?: boolean },
): Promise<{ issued: number; emailed: number; recipients: string[]; failed: string[] }> {
  const tickets = await issueEventTickets(db, params)
  if (tickets.length === 0) return { issued: 0, emailed: 0, recipients: [], failed: [] }
  const turma = await loadEventClass(db, params.classId)
  if (!turma) return { issued: tickets.length, emailed: 0, recipients: [], failed: [] }

  const { data: apps } = await db.from('school_applications')
    .select('id, person_id, status, group_id, group_role, form_data').in('id', tickets.map(t => t.application_id))
  const appById = new Map(((apps ?? []) as AppRow[]).map(a => [a.id, a]))
  const { data: emailedRows } = await db.from('event_tickets').select('id, emailed_at').in('id', tickets.map(t => t.id))
  const emailed = new Set((emailedRows ?? []).filter(r => r.emailed_at).map(r => r.id))
  const pending = tickets.filter(t => !t.revoked_at && (!params.onlyNotEmailed || !emailed.has(t.id)))
  if (pending.length === 0) return { issued: tickets.length, emailed: 0, recipients: [], failed: [] }

  // Agrupa: e-mail → ingressos. Familiar sem e-mail próprio vai para o do responsável do grupo.
  const responsibleEmail = new Map<string, string>()
  for (const app of appById.values()) {
    if (app.group_id && app.group_role === 'responsavel' && appEmail(app)) responsibleEmail.set(app.group_id, appEmail(app))
  }
  if ([...appById.values()].some(a => a.group_id && !responsibleEmail.has(a.group_id))) {
    const missing = [...new Set([...appById.values()].filter(a => a.group_id && !responsibleEmail.has(a.group_id)).map(a => a.group_id!))]
    const { data: resp } = await db.from('school_applications').select('id, form_data').in('id', missing)
    for (const r of resp ?? []) {
      const email = (((r.form_data as Record<string, unknown> | null)?.s5 as Record<string, string> | undefined)?.email ?? '').trim().toLowerCase()
      if (email) responsibleEmail.set(r.id, email)
    }
  }
  const groups = new Map<string, { name: string; lang: string | null; tickets: TicketRow[] }>()
  const add = (email: string, name: string, lang: string | null, t: TicketRow) => {
    const g = groups.get(email) ?? { name, lang, tickets: [] }
    if (!g.tickets.some(x => x.id === t.id)) g.tickets.push(t)
    groups.set(email, g)
  }
  for (const t of pending) {
    const app = appById.get(t.application_id)
    if (!app) continue
    const lang = (readEventData(app.form_data ?? {})?.lang as string | undefined) ?? null
    const own = appEmail(app)
    const main = app.group_id ? responsibleEmail.get(app.group_id) : own
    if (main) add(main, app.group_role === 'responsavel' || !app.group_id ? t.holder_name : (groups.get(main)?.name ?? t.holder_name), lang, t)
    if (own && own !== main) add(own, t.holder_name, lang, t)
  }

  const { data: org } = await db.from('organizations').select('name, email').eq('id', turma.school.organization_id).maybeSingle()
  // Responder para: e-mail do evento; sem ele, o da base. O ingresso sai de
  // qualquer jeito (antes, sem e-mail do evento, nada era enviado).
  const replyTo = turma.school.contact_email || org?.email || null
  const { sendEventTicketEmail } = await import('@/lib/email/sendEventTicketEmail')
  let sentCount = 0
  const sentTicketIds = new Set<string>()
  const recipients: string[] = []
  const failed: string[] = []
  for (const [email, g] of groups) {
    // O nome do destinatário é o do responsável (primeiro ingresso dele) quando houver.
    const ok = await sendEventTicketEmail({
      to: email,
      recipientName: g.name,
      organizationName: org?.name ?? '',
      schoolName: turma.school.name,
      className: turma.name,
      dates: eventDatesLabel(turma.starts_at, turma.ends_at),
      location: turma.location,
      replyTo,
      contactPhone: turma.school.contact_phone ?? null,
      organizationId: turma.school.organization_id,
      schoolId: turma.school.id,
      tickets: g.tickets.map(t => ({ holderName: t.holder_name, pageUrl: ticketPageUrl(params.slug, t.token), qrImageUrl: ticketQrImageUrl(t.token) })),
      language: g.lang,
    })
    if (ok) { sentCount++; recipients.push(email); g.tickets.forEach(t => sentTicketIds.add(t.id)) } else failed.push(email)
  }
  if (sentTicketIds.size) await db.from('event_tickets').update({ emailed_at: new Date().toISOString() }).in('id', [...sentTicketIds])
  return { issued: tickets.length, emailed: sentCount, recipients, failed }
}

// ── Check-in ────────────────────────────────────────────────────────────────

export type CheckinResult =
  | { status: 'ok'; ticketId: string; checkinId: string; name: string; details: string[]; alerts: string[] }
  | { status: 'repeat'; ticketId: string; name: string; at: string; by: string | null; details: string[]; alerts: string[] }
  | { status: 'invalid'; message: string; name?: string }

const CATEGORY_LABEL: Record<string, string> = {
  masculina: 'Quarto masculino', feminina: 'Quarto feminino', casal: 'Quarto de casal', familia: 'Quarto de família',
}

/** Acomodação, quarto alocado e alertas (menor, alergia, remédio) para a resposta da leitura. */
async function ticketInfo(db: AdminClient, ticket: TicketRow, app: AppRow | null, today: string) {
  const fd = app?.form_data ?? {}
  const s4 = (fd.s4 as Record<string, string> | undefined) ?? {}
  const s5 = (fd.s5 as Record<string, string> | undefined) ?? {}
  const s12 = (fd.s12 as Record<string, string> | undefined) ?? {}
  const ev = readEventData(fd)
  const details: string[] = []
  const alerts: string[] = []
  if (ev?.hospedagem === 'sem') details.push('Sem hospedagem')
  else if (s4.categoria_hospedagem) details.push(CATEGORY_LABEL[s4.categoria_hospedagem] ?? s4.categoria_hospedagem)
  type Allocation = { id: string; status: string; rooms: { name: string } | null }
  let allocation: Allocation | null = null
  if (ticket.person_id) {
    const { data } = await db.from('room_allocations')
      .select('id, status, rooms(name)')
      .eq('person_id', ticket.person_id)
      .in('status', ['confirmada', 'checkin'])
      .lte('check_in', today)
      .gte('check_out', today)
      .order('check_in', { ascending: false })
      .limit(1).maybeSingle()
    allocation = data as unknown as Allocation | null
    if (allocation?.rooms?.name) details.push(`Quarto: ${allocation.rooms.name}`)
  }
  if (app?.group_id) details.push(app.group_role === 'responsavel' ? 'Responsável pela família' : 'Inscrição de família')
  // Pacote da pessoa (familiar: cópia no próprio form_data; responsável/individual: 1ª linha do valor).
  const pkg = ev?.pacote ?? (ev?.valor?.lines?.[0]?.pacote ? { titulo: ev.valor.lines[0].pacote, dias: ev.escolhas?.titular?.dias } : null)
  if (pkg?.titulo) details.push(`Pacote: ${pkg.titulo}`)
  // Pacote por dia: avisa quem chega num dia que não escolheu.
  if (pkg?.dias?.length && !pkg.dias.includes(today)) alerts.push(`Hoje não é um dos dias do pacote (${pkg.dias.map(d => `${d.slice(8, 10)}/${d.slice(5, 7)}`).join(', ')})`)
  const age = s5.data_nascimento ? ageOn(s5.data_nascimento, today) : null
  if (age != null && age < 18) alerts.push(`Menor de idade (${age} anos)`)
  if (s12.alergias?.trim()) alerts.push(`Alergia: ${s12.alergias.trim()}`)
  if (s12.restricao_alimentar?.trim()) alerts.push(`Restrição alimentar: ${s12.restricao_alimentar.trim()}`)
  if (s12.usa_medicamento === 'sim' || s12.med_nome?.trim()) alerts.push(`Medicamento: ${s12.med_nome?.trim() || 'sim'}`)
  return { details, alerts, allocation: allocation as Allocation | null }
}

/**
 * Faz o check-in de um ingresso na turma. Confere tudo ao vivo: ingresso
 * cancelado, de outro evento, inscrição recusada ou participante que saiu
 * da turma dão vermelho mesmo sem ter passado pela revogação.
 */
export async function performCheckin(db: AdminClient, params: {
  classId: string
  ticket: { token: string } | { id: string }
  userId: string
  userName: string | null
  method: 'qr' | 'busca'
}): Promise<CheckinResult> {
  const query = db.from('event_tickets').select('id, token, class_id, application_id, person_id, holder_name, revoked_at')
  const { data: ticketData } = 'token' in params.ticket
    ? await query.eq('token', params.ticket.token).maybeSingle()
    : await query.eq('id', params.ticket.id).maybeSingle()
  const ticket = ticketData as TicketRow | null
  if (!ticket) return { status: 'invalid', message: 'Ingresso não encontrado. Confira se o QR é deste sistema.' }

  if (ticket.class_id !== params.classId) {
    const { data: other } = await db.from('school_classes').select('name, schools(name)').eq('id', ticket.class_id).maybeSingle()
    const otherName = other ? `${(other.schools as unknown as { name: string } | null)?.name ?? ''} — ${other.name}` : 'outro evento'
    return { status: 'invalid', name: ticket.holder_name, message: `Este ingresso é de ${otherName}.` }
  }
  if (ticket.revoked_at) return { status: 'invalid', name: ticket.holder_name, message: 'Ingresso cancelado (inscrição recusada ou cancelada).' }

  const { data: appData } = await db.from('school_applications')
    .select('id, person_id, status, group_id, group_role, form_data').eq('id', ticket.application_id).maybeSingle()
  const app = appData as AppRow | null
  if (!app || ['descartado', 'excluido', 'recusado'].includes(app.status)) {
    return { status: 'invalid', name: ticket.holder_name, message: 'A inscrição desta pessoa não está mais válida.' }
  }
  if (ticket.person_id) {
    const { data: enrollment } = await db.from('class_students').select('status').eq('class_id', params.classId).eq('person_id', ticket.person_id).maybeSingle()
    if (enrollment && enrollment.status !== 'ativo') {
      return { status: 'invalid', name: ticket.holder_name, message: 'Esta pessoa não está mais ativa no evento.' }
    }
  }

  const turma = await loadEventClass(db, params.classId)
  if (!turma) return { status: 'invalid', message: 'Evento não encontrado.' }
  const mode = checkinModeFor(turma.school.form_config, turma.form_config as FormConfig | null)
  const day = checkinDay(mode, turma.starts_at)
  const today = todayIso()
  const info = await ticketInfo(db, ticket, app, today)
  if (mode === 'diario' && ((turma.starts_at && today < turma.starts_at.slice(0, 10)) || (turma.ends_at && today > turma.ends_at.slice(0, 10)))) {
    info.alerts.unshift('Hoje está fora das datas do evento.')
  }

  const findExisting = async () => {
    const { data } = await db.from('event_checkins').select('checked_in_at, checked_in_by_name').eq('ticket_id', ticket.id).eq('day', day).maybeSingle()
    return data
  }
  const existing = await findExisting()
  if (existing) {
    return { status: 'repeat', ticketId: ticket.id, name: ticket.holder_name, at: existing.checked_in_at, by: existing.checked_in_by_name, details: info.details, alerts: info.alerts }
  }

  const { data: inserted, error } = await db.from('event_checkins').insert({
    ticket_id: ticket.id,
    class_id: params.classId,
    day,
    checked_in_by: params.userId,
    checked_in_by_name: params.userName,
    method: params.method,
  }).select('id').single()
  if (error || !inserted) {
    // Duas leituras ao mesmo tempo (unique ticket_id+day): a outra venceu.
    const again = await findExisting()
    if (again) return { status: 'repeat', ticketId: ticket.id, name: ticket.holder_name, at: again.checked_in_at, by: again.checked_in_by_name, details: info.details, alerts: info.alerts }
    return { status: 'invalid', name: ticket.holder_name, message: 'Não foi possível registrar o check-in. Tente de novo.' }
  }

  // Hospedagem: a primeira chegada marca o check-in do quarto alocado.
  if (info.allocation?.status === 'confirmada') {
    await db.from('room_allocations').update({ status: 'checkin', actual_check_in: today }).eq('id', info.allocation.id)
  }
  return { status: 'ok', ticketId: ticket.id, checkinId: inserted.id, name: ticket.holder_name, details: info.details, alerts: info.alerts }
}

/** Desfaz um check-in (leitura errada). Volta o quarto para "confirmada" se foi esse check-in que o marcou. */
export async function undoCheckin(db: AdminClient, params: { classId: string; checkinId: string }): Promise<boolean> {
  const { data: row } = await db.from('event_checkins').select('id, ticket_id, class_id, checked_in_at').eq('id', params.checkinId).maybeSingle()
  if (!row || row.class_id !== params.classId) return false
  await db.from('event_checkins').delete().eq('id', row.id)
  const { count } = await db.from('event_checkins').select('id', { count: 'exact', head: true }).eq('ticket_id', row.ticket_id)
  if (!count) {
    const { data: ticket } = await db.from('event_tickets').select('person_id').eq('id', row.ticket_id).maybeSingle()
    const day = new Date(row.checked_in_at).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
    if (ticket?.person_id) {
      await db.from('room_allocations').update({ status: 'confirmada', actual_check_in: null })
        .eq('person_id', ticket.person_id).eq('status', 'checkin').eq('actual_check_in', day)
    }
  }
  return true
}

/** Inscrições aceitas da turma (pré-inscrição convertida) — para emitir ingressos de quem já estava confirmado. */
export async function acceptedApplicationIds(db: AdminClient, classId: string): Promise<string[]> {
  const { data: forms } = await db.from('school_interest_forms').select('id').eq('class_id', classId).eq('status', 'convertido')
  const formIds = (forms ?? []).map(f => f.id)
  if (formIds.length === 0) return []
  const { data: apps } = await db.from('school_applications').select('id').in('interest_form_id', formIds)
  return (apps ?? []).map(a => a.id)
}
