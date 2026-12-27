'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canLeadSchool, type UnitAccessContext } from '@/lib/auth/unit-access'
import { canCheckInClass } from '@/lib/events/checkinAccess'
import {
  acceptedApplicationIds, checkinDay, checkinModeFor, extractTicketToken, issueAndSendEventTickets,
  performCheckin, undoCheckin, type CheckinResult,
} from '@/lib/events/tickets'
import type { FormConfig } from '@/lib/school/formConfig'

type Actor = { db: ReturnType<typeof createAdminClient>; ctx: UnitAccessContext; userName: string | null }

async function getActor(slug: string): Promise<Actor | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) return null
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const meta = (user.user_metadata ?? {}) as { full_name?: string; name?: string }
  return { db, ctx: { userId: user.id, orgId: org.id, role, preview }, userName: meta.full_name ?? meta.name ?? user.email ?? null }
}

async function checkinActor(slug: string, classId: string): Promise<Actor | null> {
  const actor = await getActor(slug)
  if (!actor || !(await canCheckInClass(actor.db, actor.ctx, classId))) return null
  return actor
}

/** Leitura do QR (ou código digitado) na tela de check-in. */
export async function checkinScan(slug: string, classId: string, code: string): Promise<CheckinResult> {
  const actor = await checkinActor(slug, classId)
  if (!actor) return { status: 'invalid', message: 'Você não tem acesso ao check-in deste evento.' }
  const token = extractTicketToken(code)
  if (!token) return { status: 'invalid', message: 'Este QR Code não é um ingresso do sistema.' }
  const result = await performCheckin(actor.db, { classId, ticket: { token }, userId: actor.ctx.userId, userName: actor.userName, method: 'qr' })
  revalidatePath(`/${slug}/checkin/${classId}`)
  return result
}

/** Check-in pela busca (quem perdeu o celular). */
export async function checkinTicket(slug: string, classId: string, ticketId: string): Promise<CheckinResult> {
  const actor = await checkinActor(slug, classId)
  if (!actor) return { status: 'invalid', message: 'Você não tem acesso ao check-in deste evento.' }
  const result = await performCheckin(actor.db, { classId, ticket: { id: ticketId }, userId: actor.ctx.userId, userName: actor.userName, method: 'busca' })
  revalidatePath(`/${slug}/checkin/${classId}`)
  return result
}

export async function desfazerCheckin(slug: string, classId: string, checkinId: string): Promise<{ ok: boolean }> {
  const actor = await checkinActor(slug, classId)
  if (!actor) return { ok: false }
  const ok = await undoCheckin(actor.db, { classId, checkinId })
  revalidatePath(`/${slug}/checkin/${classId}`)
  return { ok }
}

export type TicketSearchHit = { id: string; name: string; checkedAt: string | null; revoked: boolean }

function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** Busca por nome ou CPF entre os ingressos da turma (o CPF não sai do servidor). */
export async function buscarIngressos(slug: string, classId: string, q: string): Promise<TicketSearchHit[]> {
  const actor = await checkinActor(slug, classId)
  const term = q.trim()
  if (!actor || term.length < 3) return []
  const { data: rows } = await actor.db.from('event_tickets')
    .select('id, holder_name, revoked_at, school_applications(form_data)')
    .eq('class_id', classId)
  const digits = term.replace(/\D/g, '')
  const folded = fold(term)
  const hits = ((rows ?? []) as unknown as { id: string; holder_name: string; revoked_at: string | null; school_applications: { form_data: Record<string, unknown> | null } | null }[])
    .filter(r => {
      if (fold(r.holder_name).includes(folded)) return true
      if (digits.length >= 6) {
        const cpf = (((r.school_applications?.form_data?.s5) as Record<string, string> | undefined)?.cpf ?? '').replace(/\D/g, '')
        return !!cpf && cpf.includes(digits)
      }
      return false
    })
    .slice(0, 15)
  if (hits.length === 0) return []
  const { data: turma } = await actor.db.from('school_classes').select('starts_at, form_config, schools(form_config)').eq('id', classId).maybeSingle()
  const mode = checkinModeFor((turma?.schools as unknown as { form_config: FormConfig | null } | null)?.form_config ?? null, (turma?.form_config ?? null) as FormConfig | null)
  const day = checkinDay(mode, turma?.starts_at ?? null)
  const { data: checks } = await actor.db.from('event_checkins').select('ticket_id, checked_in_at').eq('day', day).in('ticket_id', hits.map(h => h.id))
  const checkedAt = new Map((checks ?? []).map(c => [c.ticket_id, c.checked_in_at]))
  return hits.map(h => ({ id: h.id, name: h.holder_name, checkedAt: checkedAt.get(h.id) ?? null, revoked: !!h.revoked_at }))
}

/** Botão "Fazer check-in" na página do ingresso (equipe logada que abriu o QR com a câmera do celular). */
export async function checkinPeloIngresso(slug: string, token: string): Promise<void> {
  const db = createAdminClient()
  const { data: ticket } = await db.from('event_tickets').select('class_id').eq('token', token).maybeSingle()
  const actor = ticket ? await checkinActor(slug, ticket.class_id) : null
  if (!ticket || !actor) redirect(`/${slug}/ingresso/${token}`)
  const result = await performCheckin(actor.db, { classId: ticket.class_id, ticket: { token }, userId: actor.ctx.userId, userName: actor.userName, method: 'qr' })
  const qs = new URLSearchParams({ checkin: result.status })
  if (result.status === 'repeat') { qs.set('at', result.at); if (result.by) qs.set('by', result.by) }
  if (result.status === 'invalid') qs.set('msg', result.message)
  redirect(`/${slug}/ingresso/${token}?${qs.toString()}`)
}

// ── Organização do check-in na turma (líder da escola ou gestão) ─────────────

async function leaderActor(slug: string, classId: string): Promise<(Actor & { schoolId: string }) | null> {
  const actor = await getActor(slug)
  if (!actor) return null
  const { data: turma } = await actor.db.from('school_classes').select('school_id, schools!inner(organization_id)').eq('id', classId).maybeSingle()
  const orgId = (turma?.schools as unknown as { organization_id: string } | null)?.organization_id
  if (!turma || orgId !== actor.ctx.orgId) return null
  if (!(await canLeadSchool(actor.ctx, turma.school_id))) return null
  return { ...actor, schoolId: turma.school_id }
}

// Ingressos e credenciadores ficam em Configurar, na área do evento.
function back(slug: string, _schoolId: string, classId: string, params: Record<string, string>): never {
  redirect(`/${slug}/eventos/${classId}/configurar?${new URLSearchParams(params).toString()}#checkin`)
}

/** Emite e manda por e-mail os ingressos de quem já estava aceito antes (ou não recebeu). */
export async function emitirIngressosConfirmados(slug: string, classId: string): Promise<void> {
  const actor = await leaderActor(slug, classId)
  if (!actor) return
  const ids = await acceptedApplicationIds(actor.db, classId)
  const { issued, emailed } = await issueAndSendEventTickets(actor.db, { slug, classId, applicationIds: ids, onlyNotEmailed: true })
  back(slug, actor.schoolId, classId, { checkin_msg: `${issued} ingresso(s) emitido(s); ${emailed} e-mail(s) enviado(s).` })
}

export async function adicionarCredenciador(slug: string, classId: string, formData: FormData): Promise<void> {
  const actor = await leaderActor(slug, classId)
  if (!actor) return
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  if (!email.includes('@')) back(slug, actor.schoolId, classId, { checkin_err: 'Informe o e-mail de login da pessoa.' })
  const { data: { users } } = await actor.db.auth.admin.listUsers({ perPage: 1000 })
  const found = users.find(u => u.email?.toLowerCase() === email)
  const { data: member } = found
    ? await actor.db.from('organization_users').select('id').eq('user_id', found.id).eq('organization_id', actor.ctx.orgId).eq('active', true).maybeSingle()
    : { data: null }
  if (!found || !member) {
    back(slug, actor.schoolId, classId, { checkin_err: `Ninguém com login nesta base usa ${email}. Crie o acesso da pessoa em Pessoas e tente de novo.` })
  }
  await actor.db.from('class_checkin_staff').upsert(
    { organization_id: actor.ctx.orgId, class_id: classId, user_id: found.id, added_by: actor.ctx.userId },
    { onConflict: 'class_id,user_id' },
  )
  back(slug, actor.schoolId, classId, { checkin_msg: 'Credenciador adicionado.' })
}

export async function removerCredenciador(slug: string, classId: string, formData: FormData): Promise<void> {
  const actor = await leaderActor(slug, classId)
  if (!actor) return
  const id = String(formData.get('staff_id') ?? '')
  await actor.db.from('class_checkin_staff').delete().eq('id', id).eq('class_id', classId)
  back(slug, actor.schoolId, classId, { checkin_msg: 'Credenciador removido.' })
}
