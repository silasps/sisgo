'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { insertStageAdvance } from '@/lib/pipelineStageAdvance'
import { getOrRegenerateToken } from '@/lib/inscricoes/resendLink'
import { getRolePreview } from '@/lib/role-preview'
import { canLeadSchool } from '@/lib/auth/unit-access'
import { assertCanEditSchoolApplicationData, saveSchoolApplicationFields } from '@/lib/school/schoolApplicationEdit'
import { SECTIONS } from './formSections'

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

// ── Família vinculada e lista de espera (formulário de evento) ───────────────

/** Desfaz o vínculo de quem tinha inscrição própria e foi incluído numa família. */
export async function desvincularFamiliar(slug: string, organizationId: string, applicationId: string): Promise<TicketActionResult> {
  let userId: string
  try { ({ userId } = await assertCanRequestHospedagem(organizationId, applicationId)) } catch { return { error: 'Sem permissão.' } }
  const db = createAdminClient()
  const { data: app } = await db.from('school_applications').select('id').eq('id', applicationId).eq('organization_id', organizationId).maybeSingle()
  if (!app) return { error: 'Inscrição não encontrada.' }
  const { unlinkFamilyMember } = await import('@/lib/events/familyLink')
  const result = await unlinkFamilyMember(db, applicationId)
  if (result.error) return { error: result.error }
  await db.from('audit_logs').insert({
    organization_id: organizationId, user_id: userId, action: 'desvincular_familia_inscricao',
    table_name: 'school_applications', record_id: applicationId,
    old_data: { responsavel_application_id: result.responsibleId ?? null }, new_data: { responsavel_application_id: null },
  })
  revalidatePath(`/${slug}/inscricoes/formulario/${applicationId}`)
  if (result.responsibleId) revalidatePath(`/${slug}/inscricoes/formulario/${result.responsibleId}`)
  revalidatePath(`/${slug}/inscricoes`)
  return { ok: 'Vínculo desfeito: a inscrição voltou a ser individual.' }
}

/**
 * Lista de espera → vaga: confere se cabe agora (como inscrição normal), tira
 * da lista (o responsável e a família), e manda e-mail com o link — se tiver
 * valor, o link abre direto no pagamento. Depois a equipe aceita como sempre.
 */
export async function oferecerVaga(slug: string, organizationId: string, applicationId: string): Promise<TicketActionResult & { url?: string }> {
  let userId: string
  try { ({ userId } = await assertCanRequestHospedagem(organizationId, applicationId)) } catch { return { error: 'Sem permissão.' } }
  const db = createAdminClient()
  const { data: app } = await db.from('school_applications')
    .select('id, organization_id, school_id, class_id, status, group_id, group_role, form_data')
    .eq('id', applicationId).eq('organization_id', organizationId).maybeSingle()
  if (!app) return { error: 'Inscrição não encontrada.' }
  const fd = (app.form_data as Record<string, unknown> | null) ?? {}
  const { readEventData, priceForFormData } = await import('@/lib/school/eventForm')
  const ev = readEventData(fd)
  if (!ev?.lista_espera) return { error: 'Esta inscrição não está na lista de espera.' }
  if (ev.membro) return { error: 'Ofereça a vaga na inscrição do responsável pela família.' }

  const { loadEventFormContext, eventCapacityIssue } = await import('@/lib/school/eventFormServer')
  const ctx = await loadEventFormContext(db, app.school_id, app.class_id)
  if (!ctx?.config) return { error: 'Formulário do evento não encontrado.' }
  const now = new Date().toISOString()
  const offeredFd = { ...fd, ev: { ...ev, lista_espera: null, vaga_oferecida_em: now } }
  const issue = await eventCapacityIssue(db, { id: app.id, class_id: app.class_id, form_data: offeredFd }, ctx.config)
  if (issue) return { error: `Ainda não há vaga para esta inscrição: ${issue.message}` }

  await db.from('school_applications').update({ form_data: offeredFd }).eq('id', app.id)
  if (app.group_id) {
    const { data: members } = await db.from('school_applications').select('id, form_data').eq('group_id', app.group_id).neq('id', app.id)
    for (const m of members ?? []) {
      const mfd = (m.form_data as Record<string, unknown> | null) ?? {}
      const mev = readEventData(mfd)
      if (mev?.lista_espera) await db.from('school_applications').update({ form_data: { ...mfd, ev: { ...mev, lista_espera: null, vaga_oferecida_em: now } } }).eq('id', m.id)
    }
  }

  const price = priceForFormData(ctx.config, ctx.pricing, offeredFd)
  const needsPayment = price.total > 0 && (!!ctx.pix || !!ctx.paymentInfo)
  let url: string | undefined
  if (needsPayment) {
    const token = await getOrRegenerateToken(db, 'school_applications', app.id, organizationId)
    if (!('error' in token)) {
      const { getOrCreateShortLink } = await import('@/lib/shortLinks')
      url = await getOrCreateShortLink({ organizationId, targetPath: `/${slug}/formulario/${token.token}`, createdBy: null })
    }
  }

  const s5 = (fd.s5 as Record<string, string> | undefined) ?? {}
  const nome = ((fd.s1 as Record<string, string> | undefined)?.nome ?? '').split(' ')[0]
  const email = (s5.email ?? '').trim()
  const evento = ctx.turma?.name || ctx.school.name
  if (email) {
    const t = offerTexts(ev.lang, nome, evento, needsPayment)
    const { sendNoticeEmail } = await import('@/lib/email/sendNoticeEmail')
    await sendNoticeEmail({
      organizationId, to: [email], subject: t.subject, title: t.title, paragraphs: t.paragraphs,
      ...(url ? { cta: { url, label: t.cta } } : {}),
    }).catch(() => {})
  }
  await db.from('audit_logs').insert({
    organization_id: organizationId, user_id: userId, action: 'oferecer_vaga_lista_espera',
    table_name: 'school_applications', record_id: app.id,
    old_data: { lista_espera: ev.lista_espera }, new_data: { lista_espera: null, vaga_oferecida_em: now, valor: price.total },
  })
  revalidatePath(`/${slug}/inscricoes/formulario/${applicationId}`)
  revalidatePath(`/${slug}/inscricoes`)
  return {
    ok: email ? `Vaga oferecida. ${nome || 'A pessoa'} recebeu um e-mail${needsPayment ? ' com o link para pagar' : ''}.` : 'Vaga oferecida (a inscrição não tem e-mail: avise a pessoa).',
    url,
  }
}

function offerTexts(lang: string | undefined, nome: string, evento: string, pay: boolean) {
  if (lang === 'en') return {
    subject: `A spot opened up — ${evento}`,
    title: 'A spot opened up for you',
    paragraphs: [
      `Hi${nome ? ` ${nome}` : ''}! A spot opened up for ${evento} and your registration has left the waiting list.`,
      pay ? 'To secure your spot, complete the payment through the link below.' : 'The organizers will confirm your registration and you will receive your ticket by email.',
    ],
    cta: 'Complete payment',
  }
  if (lang === 'es') return {
    subject: `Se liberó un cupo — ${evento}`,
    title: 'Se liberó un cupo para ti',
    paragraphs: [
      `¡Hola${nome ? ` ${nome}` : ''}! Se liberó un cupo en ${evento} y tu inscripción salió de la lista de espera.`,
      pay ? 'Para asegurar tu cupo, completa el pago en el enlace de abajo.' : 'La organización confirmará tu inscripción y recibirás tu entrada por correo.',
    ],
    cta: 'Completar el pago',
  }
  return {
    subject: `Surgiu uma vaga — ${evento}`,
    title: 'Surgiu uma vaga para você',
    paragraphs: [
      `Olá${nome ? `, ${nome}` : ''}! Surgiu uma vaga em ${evento} e a sua inscrição saiu da lista de espera.`,
      pay ? 'Para garantir a vaga, conclua o pagamento pelo link abaixo.' : 'A organização vai confirmar a sua inscrição e você recebe o ingresso por e-mail.',
    ],
    cta: 'Concluir o pagamento',
  }
}

// Lápis de cada seção na tela da inscrição: salva só os campos daquela seção.
// DH sempre; líder da escola só com a inscrição em andamento (ver
// assertCanEditSchoolApplicationData). Os campos aceitos vêm de SECTIONS,
// então o form não consegue gravar chave arbitrária.
export async function editarSecaoAluno(
  params: { slug: string; organizationId: string; applicationId: string; sectionKey: string },
  formData: FormData
): Promise<{ error?: string }> {
  let userId: string
  try {
    userId = await assertCanEditSchoolApplicationData(params.organizationId, params.applicationId)
  } catch {
    return { error: 'Você não pode mais editar esta inscrição. Depois que o processo termina, só o DH altera os dados.' }
  }

  const section = SECTIONS.find(s => s.key === params.sectionKey)
  if (!section) return { error: 'Seção inválida.' }

  const fields: Record<string, string> = {}
  for (const field of section.fields) {
    const raw = formData.get(field.key)
    if (typeof raw === 'string') fields[field.key] = raw.trim()
  }

  const result = await saveSchoolApplicationFields({
    organizationId: params.organizationId,
    applicationId: params.applicationId,
    userId,
    updates: { [params.sectionKey]: fields },
  })
  if (result.error) return result

  revalidatePath(`/${params.slug}/inscricoes/formulario/${params.applicationId}`)
  return {}
}
