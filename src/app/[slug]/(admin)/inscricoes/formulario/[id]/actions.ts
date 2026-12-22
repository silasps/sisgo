'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { insertStageAdvance } from '@/lib/pipelineStageAdvance'
import { getOrRegenerateToken } from '@/lib/inscricoes/resendLink'
import { getRolePreview } from '@/lib/role-preview'
import { canLeadSchool } from '@/lib/auth/unit-access'

async function assertDh(organizationId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('unauthorized')

  const { data: orgUsers } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)

  const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const role = memberships.find(m => m.roles?.name === 'superadmin')?.roles?.name
    ?? memberships.find(m => m.organization_id === organizationId)?.roles?.name
    ?? ''
  if (!['superadmin', 'admin_base', 'dh'].includes(role)) throw new Error('forbidden')

  return user.id
}

// applicationId presente pra checar o VÍNCULO com a escola da inscrição
// (não basta o papel principal ser lider_eted — ver lib/auth/unit-access.ts).
async function assertCanRequestHospedagem(organizationId: string, applicationId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('unauthorized')

  const { data: orgUsers } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)

  const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const role = memberships.find(m => m.roles?.name === 'superadmin')?.roles?.name
    ?? memberships.find(m => m.organization_id === organizationId)?.roles?.name
    ?? ''
  if (!['superadmin', 'admin_base', 'lider_base', 'dh', 'lider_eted'].includes(role)) throw new Error('forbidden')

  const preview = await getRolePreview(role)
  const effectiveRole = preview?.role ?? role
  if (!['superadmin', 'admin_base', 'lider_base', 'dh'].includes(effectiveRole)) {
    const { data: app } = await createAdminClient()
      .from('school_applications')
      .select('school_id')
      .eq('id', applicationId)
      .eq('organization_id', organizationId)
      .maybeSingle()
    const canLead = await canLeadSchool({ userId: user.id, orgId: organizationId, role: effectiveRole, preview }, app?.school_id ?? null)
    if (!canLead) throw new Error('forbidden')
  }

  return { userId: user.id, role }
}

export async function solicitarHospedagemAluno(params: {
  slug: string
  organizationId: string
  ministryId: string | null
  staffApplicationId: string // reaproveita o nome de campo do componente compartilhado — na prática é o applicationId (school_applications.id)
  guestName: string
  arrivalDate: string
  departureDate?: string | null
  notes: string | null
}) {
  const applicationId = params.staffApplicationId
  const { userId, role } = await assertCanRequestHospedagem(params.organizationId, applicationId)
  const sb = createAdminClient()

  const { data: existing } = await sb
    .from('service_requests')
    .select('id')
    .eq('school_application_id', applicationId)
    .eq('request_type', 'hospedagem_aluno')
    .in('status', ['pendente', 'em_analise'])
    .maybeSingle()

  if (existing) {
    await sb.from('service_requests').update({
      requested_arrival_date: params.arrivalDate,
      requested_departure_date: params.departureDate || null,
      description: params.notes,
    }).eq('id', existing.id)
  } else {
    await sb.from('service_requests').insert({
      organization_id: params.organizationId,
      requester_id: userId,
      requester_role: role,
      target_department: 'hospitalidade',
      request_type: 'hospedagem_aluno',
      subject: `Hospedagem — ${params.guestName}`,
      description: params.notes,
      school_application_id: applicationId,
      requested_arrival_date: params.arrivalDate,
      requested_departure_date: params.departureDate || null,
    })
  }

  revalidatePath(`/${params.slug}/inscricoes/formulario/${applicationId}`)
  revalidatePath(`/${params.slug}/inscricoes`)
  revalidatePath(`/${params.slug}/pendentes`)
}

// Devolve o link do formulário pro líder reenviar — se o token ainda for
// válido, devolve o mesmo (o formulário já preenchido continua lá, a pessoa
// só termina de onde parou); se expirou, gera um novo token/prazo na mesma
// school_applications, sem apagar nada do que já foi respondido.
export async function reenviarLinkFormulario(params: {
  slug: string
  organizationId: string
  applicationId: string
}) {
  await assertCanRequestHospedagem(params.organizationId, params.applicationId)
  const sb = createAdminClient()
  const result = await getOrRegenerateToken(sb, 'school_applications', params.applicationId, params.organizationId)
  if ('error' in result) throw new Error(result.error)
  const { getOrCreateShortLink } = await import('@/lib/shortLinks')
  const url = await getOrCreateShortLink({
    organizationId: params.organizationId,
    targetPath: `/${params.slug}/formulario/${result.token}`,
    createdBy: null,
  })
  return { url }
}

export async function avancarEtapaAluno(params: {
  applicationId: string
  organizationId: string
  slug: string
  fromStage: string
  toStage: string
  reason: string
}) {
  if (!params.reason.trim()) throw new Error('Justificativa obrigatória')
  const userId = await assertDh(params.organizationId)
  await insertStageAdvance(createAdminClient(), {
    organizationId: params.organizationId,
    applicationType: 'aluno',
    applicationId: params.applicationId,
    fromStage: params.fromStage,
    toStage: params.toStage,
    reason: params.reason.trim(),
    userId,
  })
  revalidatePath(`/${params.slug}/inscricoes/formulario/${params.applicationId}`)
}

// ── Ingresso do evento: reenviar e corrigir e-mail ──────────────────────────
// Mesma permissão de pedir hospedagem: gestão ou quem lidera a escola do
// evento. O ingresso só sai para inscrição aceita (ou que já tem ingresso).

type TicketActionResult = { ok?: string; error?: string }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

async function loadTicketApp(organizationId: string, applicationId: string) {
  const db = createAdminClient()
  const { data: app } = await db.from('school_applications')
    .select('id, class_id, person_id, group_id, group_role, interest_form_id, form_data, school_interest_forms(status)')
    .eq('id', applicationId).eq('organization_id', organizationId).maybeSingle()
  return { db, app }
}

async function sendTicketFor(
  db: ReturnType<typeof createAdminClient>,
  slug: string,
  app: { id: string; class_id: string | null; person_id: string | null; group_id: string | null; group_role: string | null; school_interest_forms: unknown },
  opts: { ignoreRecent?: boolean } = {},
): Promise<TicketActionResult> {
  if (!app.class_id) return { error: 'Inscrição sem turma.' }
  const { data: ticket } = await db.from('event_tickets').select('id, revoked_at, emailed_at').eq('application_id', app.id).maybeSingle()
  if (ticket?.revoked_at) return { error: 'O ingresso desta inscrição foi cancelado.' }
  if (!ticket) {
    const formStatus = (app.school_interest_forms as { status?: string } | null)?.status
    let accepted = formStatus === 'convertido'
    if (!accepted && app.person_id) {
      const { count } = await db.from('class_students').select('id', { count: 'exact', head: true })
        .eq('class_id', app.class_id).eq('person_id', app.person_id).eq('status', 'ativo')
      accepted = !!count
    }
    if (!accepted) return { error: 'A inscrição ainda não foi aceita. O ingresso sai quando ela for aceita.' }
  }
  if (!opts.ignoreRecent && ticket?.emailed_at && Date.now() - new Date(ticket.emailed_at).getTime() < 60_000) {
    return { error: 'O ingresso acabou de ser enviado. Espere um minuto antes de reenviar.' }
  }
  // Responsável reenvia os ingressos da família toda; familiar, só o dele.
  let applicationIds = [app.id]
  if (app.group_id && app.group_role === 'responsavel') {
    const { data: members } = await db.from('event_tickets').select('application_id, school_applications!inner(group_id)')
      .eq('school_applications.group_id', app.group_id).is('revoked_at', null)
    applicationIds = [...new Set([app.id, ...((members ?? []) as { application_id: string }[]).map(m => m.application_id)])]
  }
  const { issueAndSendEventTickets } = await import('@/lib/events/tickets')
  const result = await issueAndSendEventTickets(db, { slug, classId: app.class_id, applicationIds, onlyNotEmailed: false })
  if (result.recipients.length) {
    return { ok: `Ingresso enviado para ${result.recipients.join(', ')}.${result.failed.length ? ` Falhou para ${result.failed.join(', ')}.` : ''}` }
  }
  if (result.failed.length) return { error: `Não foi possível enviar para ${result.failed.join(', ')}. Confira o e-mail e tente de novo.` }
  return { error: 'Esta inscrição não tem e-mail para receber o ingresso. Corrija o e-mail e envie de novo.' }
}

export async function reenviarIngresso(slug: string, organizationId: string, applicationId: string): Promise<TicketActionResult> {
  try { await assertCanRequestHospedagem(organizationId, applicationId) } catch { return { error: 'Sem permissão.' } }
  const { db, app } = await loadTicketApp(organizationId, applicationId)
  if (!app) return { error: 'Inscrição não encontrada.' }
  const result = await sendTicketFor(db, slug, app)
  revalidatePath(`/${slug}/inscricoes/formulario/${applicationId}`)
  return result
}

// Corrige o e-mail digitado errado: na inscrição, na pré-inscrição ligada e
// nos familiares que repetiam o mesmo e-mail. Fica registrado em audit_logs.
// O ingresso continua o mesmo (mesmo QR); com `resend`, vai pro e-mail novo.
export async function corrigirEmailParticipante(
  slug: string, organizationId: string, applicationId: string, newEmailRaw: string, resend: boolean,
): Promise<TicketActionResult> {
  let userId: string
  try { userId = (await assertCanRequestHospedagem(organizationId, applicationId)).userId } catch { return { error: 'Sem permissão.' } }
  const newEmail = newEmailRaw.trim().toLowerCase()
  if (!EMAIL_RE.test(newEmail)) return { error: 'Digite um e-mail válido.' }
  const { db, app } = await loadTicketApp(organizationId, applicationId)
  if (!app) return { error: 'Inscrição não encontrada.' }

  const formData = (app.form_data as Record<string, unknown> | null) ?? {}
  const s5 = (formData.s5 as Record<string, unknown> | undefined) ?? {}
  const oldEmail = String(s5.email ?? '').trim().toLowerCase()
  if (oldEmail === newEmail) return resend ? sendTicketFor(db, slug, app, { ignoreRecent: true }) : { ok: 'O e-mail já é esse.' }

  const now = new Date().toISOString()
  const { error } = await db.from('school_applications')
    .update({ form_data: { ...formData, s5: { ...s5, email: newEmail } }, edited_by: userId, edited_at: now })
    .eq('id', app.id)
  if (error) return { error: 'Não foi possível salvar o e-mail.' }
  if (app.interest_form_id) await db.from('school_interest_forms').update({ email: newEmail }).eq('id', app.interest_form_id)
  if (app.group_id && app.group_role === 'responsavel' && oldEmail) {
    const { data: members } = await db.from('school_applications').select('id, form_data').eq('group_id', app.group_id).neq('id', app.id)
    for (const m of members ?? []) {
      const fd = (m.form_data as Record<string, unknown> | null) ?? {}
      const ms5 = (fd.s5 as Record<string, unknown> | undefined) ?? {}
      if (String(ms5.email ?? '').trim().toLowerCase() === oldEmail) {
        await db.from('school_applications').update({ form_data: { ...fd, s5: { ...ms5, email: newEmail } } }).eq('id', m.id)
      }
    }
  }
  await db.from('audit_logs').insert({
    organization_id: organizationId, user_id: userId, action: 'corrigir_email_inscricao',
    table_name: 'school_applications', record_id: app.id,
    old_data: { email: oldEmail || null }, new_data: { email: newEmail },
  })

  let result: TicketActionResult = { ok: `E-mail alterado para ${newEmail}.` }
  if (resend) {
    const { data: hasTicket } = await db.from('event_tickets').select('id').eq('application_id', app.id).is('revoked_at', null).maybeSingle()
    if (hasTicket) {
      const sent = await sendTicketFor(db, slug, app, { ignoreRecent: true })
      result = sent.ok ? { ok: `E-mail alterado. ${sent.ok}` } : { error: `E-mail alterado, mas o ingresso não foi enviado: ${sent.error}` }
    }
  }
  revalidatePath(`/${slug}/inscricoes/formulario/${applicationId}`)
  return result
}
