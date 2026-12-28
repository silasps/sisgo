'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { insertStageAdvance } from '@/lib/pipelineStageAdvance'
import { getOrRegenerateToken } from '@/lib/inscricoes/resendLink'
import { getOrCreateReferenceForm, getPendingReferenceForm, reassignReferenceForm, getReferenceEmailContext, buildReferenceUrl } from '@/lib/staff/referenceForms'
import { getReferenceContact, REFERENCE_OPEN_STATUSES, type StaffReferenceType } from '@/lib/staff/referenceContact'
import { canReviewStaffApplication } from '@/lib/auth/unit-access'
import { getRolePreview } from '@/lib/role-preview'
import { seedDefaultBackgroundChecks, type SeededBackgroundCheck } from '@/lib/background-checks/defaults'
import { requiresDocument } from '@/lib/background-checks/documents'
import { assertCanEditStaffApplicationData, saveStaffApplicationFields } from '@/lib/staff/staffApplicationEdit'
import { hasMinorsConductAlert } from '@/lib/staff/referenceDisplay'
import { SECTIONS } from './formSections'
import { extractPfCertidaoFromPdf, shouldReadPfCode, certidaoUpdateFields } from '@/lib/background-checks/certidaoCode'

async function assertCanManage(organizationId: string) {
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
  if (!['superadmin', 'admin_base', 'lider_base', 'dh'].includes(role)) throw new Error('forbidden')

  return user.id
}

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

// Devolve o link do formulário pro DH/líder reenviar ao obreiro — mesma
// lógica que a escola já usa (reenviarLinkFormulario), via helper
// compartilhado, já que staff_applications tem token/token_expires_at no
// mesmo formato que school_applications.
export async function reenviarLinkFormularioObreiro(params: {
  slug: string
  organizationId: string
  applicationId: string
}) {
  await assertCanManage(params.organizationId)
  const sb = createAdminClient()
  const result = await getOrRegenerateToken(sb, 'staff_applications', params.applicationId, params.organizationId)
  if ('error' in result) throw new Error(result.error)
  const { getOrCreateShortLink } = await import('@/lib/shortLinks')
  const url = await getOrCreateShortLink({
    organizationId: params.organizationId,
    targetPath: `/${params.slug}/formulario-obreiro/${result.token}`,
    createdBy: null,
  })
  return { url }
}

// Reenvia o e-mail com o link (não só copia/gera) — pro caso relatado de
// "cliquei em enviar mas o e-mail nunca chegou". Reaproveita o mesmo token
// (ou gera um novo se expirado) e reenvia via Brevo.
export async function reenviarEmailFormularioObreiro(params: {
  slug: string
  organizationId: string
  applicationId: string
}) {
  await assertCanManage(params.organizationId)
  const sb = createAdminClient()

  const tokenResult = await getOrRegenerateToken(sb, 'staff_applications', params.applicationId, params.organizationId)
  if ('error' in tokenResult) throw new Error(tokenResult.error)

  const { data: app } = await sb
    .from('staff_applications')
    .select('ministry_id, token_expires_at, staff_interest_forms(full_name, email, language)')
    .eq('id', params.applicationId)
    .single()
  const interestForm = app?.staff_interest_forms as unknown as { full_name?: string; email?: string; language?: string | null } | null
  if (!interestForm?.email) throw new Error('Candidato sem e-mail cadastrado')

  const { resendStaffApplicationEmail } = await import('@/lib/staff/staffApplicationInvite')
  const result = await resendStaffApplicationEmail({
    slug: params.slug,
    token: tokenResult.token,
    expiresAt: app!.token_expires_at as string,
    organizationId: params.organizationId,
    ministryId: app?.ministry_id ?? null,
    fullName: interestForm.full_name ?? '',
    email: interestForm.email,
    language: interestForm.language ?? null,
  })
  if (result.emailWarning) throw new Error(result.emailErrorDetail ?? result.emailWarning)
  return { success: true }
}

// Editar o e-mail do candidato nesta fase (formulário ainda incompleto) —
// forma rápida de corrigir um e-mail digitado errado sem precisar voltar
// pra lista de Inscrições.
export async function editarEmailInteresseObreiro(params: {
  organizationId: string
  interestFormId: string
  email: string
}) {
  await assertCanManage(params.organizationId)
  const email = params.email.trim()
  if (!email) throw new Error('E-mail obrigatório')
  const sb = createAdminClient()
  await sb.from('staff_interest_forms').update({ email }).eq('id', params.interestFormId)
  return { success: true, email }
}

// OK do DH na resposta do pastor/amigo (com consideração opcional): é o que
// conclui a etapa. `reviewed: false` desfaz a conferência.
export async function conferirReferencia(params: {
  staffApplicationId: string
  organizationId: string
  slug: string
  tipo: 'pastor' | 'amigo'
  reviewed: boolean
  notes: string
}): Promise<{ ok: true } | { error: string }> {
  const userId = await assertDh(params.organizationId)
  if (params.tipo !== 'pastor' && params.tipo !== 'amigo') return { error: 'Recomendação inválida.' }
  const sb = createAdminClient()
  const { data: app } = await sb.from('staff_applications').select('id')
    .eq('id', params.staffApplicationId).eq('organization_id', params.organizationId).maybeSingle()
  if (!app) return { error: 'Inscrição não encontrada.' }

  if (params.reviewed && !params.notes.trim()) {
    const { data: ref, error: refError } = await sb.from('reference_forms').select('form_data')
      .eq('staff_application_id', params.staffApplicationId).eq('type', params.tipo).maybeSingle()
    if (refError) return { error: 'Não foi possível salvar. Tente de novo.' }
    if (hasMinorsConductAlert(ref?.form_data)) {
      return { error: 'Esta resposta tem alerta de conduta com menores: escreva a consideração antes de dar o OK.' }
    }
  }

  const { data: updated, error } = await sb.from('reference_forms')
    .update(params.reviewed
      ? { reviewed_at: new Date().toISOString(), reviewed_by: userId, review_notes: params.notes.trim() || null }
      : { reviewed_at: null, reviewed_by: null })
    .eq('staff_application_id', params.staffApplicationId)
    .eq('type', params.tipo)
    .eq('status', 'enviado')
    .select('id')
  if (error) return { error: 'Não foi possível salvar. Tente de novo.' }
  if (!updated?.length) return { error: 'Esta recomendação ainda não foi respondida.' }

  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.staffApplicationId}`)
  revalidatePath(`/${params.slug}/inscricoes`)
  return { ok: true }
}

type ReferenceParams = { staffApplicationId: string; organizationId: string; slug: string; tipo: StaffReferenceType }

async function loadOpenApplication(params: ReferenceParams) {
  if (params.tipo !== 'pastor' && params.tipo !== 'amigo') return null
  const { data } = await createAdminClient().from('staff_applications')
    .select('id, status, form_data, ministry_id, school_id, staff_interest_forms(full_name)')
    .eq('id', params.staffApplicationId).eq('organization_id', params.organizationId)
    .in('status', REFERENCE_OPEN_STATUSES).maybeSingle()
  return data
}
const NOT_OPEN = 'Esta inscrição já foi encerrada.'

async function sendReferenceEmail(
  params: ReferenceParams, app: NonNullable<Awaited<ReturnType<typeof loadOpenApplication>>>,
  to: string, link: { token: string; expiresAt: string },
) {
  const { sendReferenceRequestEmail } = await import('@/lib/email/sendReferenceRequestEmail')
  const { contextLabel, replyTo } = await getReferenceEmailContext(createAdminClient(), params.organizationId, app)
  const s2 = (app.form_data as { s2?: { nome?: string } } | null)?.s2
  // No rascunho a pessoa pode ainda não ter preenchido o nome no formulário.
  const preform = app.staff_interest_forms as unknown as { full_name: string | null } | null
  return sendReferenceRequestEmail({
    to, recommenderRole: params.tipo, candidateName: s2?.nome || preform?.full_name || 'Obreiro', contextLabel,
    formUrl: await buildReferenceUrl(params.slug, link.token), expiresAt: link.expiresAt,
    replyTo, organizationId: params.organizationId,
  }).catch(() => ({ success: false, error: undefined }))
}

// Link do pedido para mandar por WhatsApp etc. Mesmo acesso da tela: quem
// analisa a inscrição.
export async function copiarLinkReferencia(params: ReferenceParams): Promise<{ url: string } | { error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Entre de novo para continuar.' }
  const { data: orgUsers } = await supabase.from('organization_users')
    .select('organization_id, roles(name)').eq('user_id', user.id).eq('active', true)
  const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const realRole = memberships.find(m => m.roles?.name === 'superadmin')?.roles?.name
    ?? memberships.find(m => m.organization_id === params.organizationId)?.roles?.name ?? ''
  const preview = await getRolePreview(realRole)
  const app = await loadOpenApplication(params)
  if (!app) return { error: NOT_OPEN }
  if (!(await canReviewStaffApplication({ userId: user.id, orgId: params.organizationId, role: preview?.role ?? realRole, preview }, app.school_id, app.ministry_id))) {
    return { error: 'Sem permissão.' }
  }
  const link = await getPendingReferenceForm(createAdminClient(), app.id, params.tipo)
  if ('error' in link) return link
  return { url: await buildReferenceUrl(params.slug, link.token) }
}

export async function reenviarEmailReferencia(params: ReferenceParams): Promise<{ email: string } | { error: string }> {
  await assertDh(params.organizationId)
  const app = await loadOpenApplication(params)
  if (!app) return { error: NOT_OPEN }
  const { email } = getReferenceContact(app.form_data, params.tipo)
  if (!email) return { error: 'Falta o e-mail de quem vai responder.' }
  const link = await getPendingReferenceForm(createAdminClient(), app.id, params.tipo)
  if ('error' in link) return link
  const sent = await sendReferenceEmail(params, app, email, link)
  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${app.id}`)
  if (!sent.success) return { error: sent.error === 'quota_atingida' ? 'O limite de e-mails de hoje acabou. Copie o link e mande por WhatsApp.' : 'O e-mail não saiu. Confira o endereço ou copie o link.' }
  return { email }
}

// Troca quem responde (ex.: a liderança da última escola no lugar do pastor):
// link novo, o antigo deixa de valer, e o pedido sai para a nova pessoa. O que
// o candidato informou continua na seção 4 (ver lib/staff/referenceContact), e
// uma resposta já recebida fica guardada como resposta anterior.
export async function trocarQuemResponde(params: ReferenceParams & { nome: string; email: string; telefone: string; substituirResposta: boolean }): Promise<
  { url: string; emailSent: boolean | null } | { error: string }
> {
  const userId = await assertDh(params.organizationId)
  const nome = params.nome.trim()
  const email = params.email.trim().toLowerCase()
  if (!nome) return { error: 'Informe o nome de quem vai responder.' }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'E-mail inválido.' }
  const app = await loadOpenApplication(params)
  if (!app) return { error: NOT_OPEN }
  const sb = createAdminClient()

  const link = await reassignReferenceForm(sb, app.id, params.tipo, {
    currentName: getReferenceContact(app.form_data, params.tipo).nome, replaceAnswer: params.substituirResposta === true,
  })
  if ('error' in link) return link

  const { data: authUser } = await sb.auth.admin.getUserById(userId)
  const formData = (app.form_data as Record<string, unknown> | null) ?? {}
  const { error } = await sb.from('staff_applications').update({
    form_data: {
      ...formData,
      referencias: {
        ...((formData.referencias as Record<string, unknown> | undefined) ?? {}),
        [params.tipo]: {
          nome, email, telefone: params.telefone.trim(),
          por_nome: (authUser.user?.user_metadata?.full_name as string | undefined) ?? authUser.user?.email ?? null,
          em: new Date().toISOString(),
        },
      },
    },
  }).eq('id', app.id)
  if (error) return { error: 'Não foi possível salvar. Tente de novo.' }

  const sent = email ? await sendReferenceEmail(params, app, email, link) : null
  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${app.id}`)
  return { url: await buildReferenceUrl(params.slug, link.token), emailSent: sent ? sent.success : null }
}

const REFERENCE_STAGE: Record<StaffReferenceType, string> = {
  pastor: 'Recomendação do pastor',
  amigo: 'Recomendação do amigo',
}

async function markReferenceSkipped(
  params: { staffApplicationId: string; organizationId: string }, tipo: StaffReferenceType, reason: string, userId: string,
) {
  const at = new Date().toISOString()
  const { data, error } = await createAdminClient().from('staff_applications').update(tipo === 'amigo'
    ? { amigo_reference_skip_reason: reason, amigo_reference_skipped_by: userId, amigo_reference_skipped_at: at }
    : { pastor_reference_skip_reason: reason, pastor_reference_skipped_by: userId, pastor_reference_skipped_at: at },
  ).eq('id', params.staffApplicationId).eq('organization_id', params.organizationId)
    .in('status', REFERENCE_OPEN_STATUSES).select('id').maybeSingle()
  if (error || !data) throw new Error('Não foi possível registrar a justificativa')
}

// Recomendação que não vai ser respondida: a etapa avança com o motivo registrado.
export async function pularReferencia(params: {
  tipo: StaffReferenceType
  staffApplicationId: string
  organizationId: string
  slug: string
  reason: string
}) {
  if (!params.reason.trim()) throw new Error('Justificativa obrigatória')
  const userId = await assertDh(params.organizationId)
  await markReferenceSkipped(params, params.tipo, params.reason.trim(), userId)
  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.staffApplicationId}`)
}

// Volta a cobrar uma recomendação pulada (engano, ou o candidato conseguiu alguém).
export async function desfazerPularReferencia(params: {
  tipo: StaffReferenceType
  staffApplicationId: string
  organizationId: string
  slug: string
}) {
  await assertDh(params.organizationId)
  const sb = createAdminClient()
  const { data, error } = await sb.from('staff_applications').update(params.tipo === 'amigo'
    ? { amigo_reference_skip_reason: null, amigo_reference_skipped_by: null, amigo_reference_skipped_at: null }
    : { pastor_reference_skip_reason: null, pastor_reference_skipped_by: null, pastor_reference_skipped_at: null },
  ).eq('id', params.staffApplicationId).eq('organization_id', params.organizationId)
    .in('status', REFERENCE_OPEN_STATUSES).select('id').maybeSingle()
  if (error || !data) throw new Error('Não foi possível desfazer')
  // Se veio de "Avançar etapa manualmente", o avanço também sai, senão a barra
  // continuaria adiante com a recomendação pendente.
  const { error: advanceError } = await sb.from('pipeline_stage_advances').delete()
    .eq('application_type', 'obreiro').eq('application_id', params.staffApplicationId).eq('to_stage', REFERENCE_STAGE[params.tipo])
  if (advanceError) throw new Error('Não foi possível desfazer')
  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.staffApplicationId}`)
}

// DH resolve a autorização do responsável (candidato menor de idade) sem
// depender do e-mail — cobre o caso de ter falado com o responsável por
// telefone, por exemplo. Reaproveita a mesma linha de reference_forms que o
// fluxo por e-mail usaria (getOrCreateReferenceForm já cria se não existir),
// só marcando como resolvida com o que o DH registrar.
export async function resolverAutorizacaoResponsavelManualmente(params: {
  staffApplicationId: string
  organizationId: string
  slug: string
  nomeResponsavel: string
  observacoes: string
}) {
  if (!params.nomeResponsavel.trim()) throw new Error('Nome do responsável é obrigatório')
  const userId = await assertDh(params.organizationId)
  const sb = createAdminClient()

  const created = await getOrCreateReferenceForm(sb, params.staffApplicationId, 'responsavel')
  if ('error' in created) throw new Error(created.error)

  await sb.from('reference_forms')
    .update({
      status: 'enviado',
      form_data: {
        responsavel_nome_confirma: params.nomeResponsavel.trim(),
        observacoes: params.observacoes.trim() || null,
        resolvido_manualmente: true,
        resolvido_por: userId,
        resolvido_em: new Date().toISOString(),
      },
    })
    .eq('staff_application_id', params.staffApplicationId)
    .eq('type', 'responsavel')

  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.staffApplicationId}`)
}

export async function avancarEtapaObreiro(params: {
  applicationId: string
  organizationId: string
  slug: string
  fromStage: string
  toStage: string
  reason: string
}) {
  if (!params.reason.trim()) throw new Error('Justificativa obrigatória')
  const userId = await assertDh(params.organizationId)
  const sb = createAdminClient()
  // Avançar uma recomendação sem resposta é o mesmo que pulá-la: a pendência
  // sai junto. Se já foi respondida, continua faltando a conferência do DH.
  const tipo = (['pastor', 'amigo'] as const).find(t => REFERENCE_STAGE[t] === params.toStage)
  if (tipo) {
    const { data: ref, error } = await sb.from('reference_forms').select('status')
      .eq('staff_application_id', params.applicationId).eq('type', tipo).maybeSingle()
    if (error) throw new Error('Não foi possível consultar a recomendação')
    if (ref?.status !== 'enviado') {
      await markReferenceSkipped({ staffApplicationId: params.applicationId, organizationId: params.organizationId }, tipo, params.reason.trim(), userId)
    }
  }
  await insertStageAdvance(sb, {
    organizationId: params.organizationId,
    applicationType: 'obreiro',
    applicationId: params.applicationId,
    fromStage: params.fromStage,
    toStage: params.toStage,
    reason: params.reason.trim(),
    userId,
  })
  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.applicationId}`)
}

async function assertCanHandoffHospedagem(organizationId: string, ministryId: string | null) {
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

  if (['superadmin', 'admin_base', 'lider_base', 'dh'].includes(role)) return { userId: user.id, role }

  if (role === 'lider_ministerio' && ministryId) {
    const { data: leaderRow } = await supabase
      .from('ministry_leaders')
      .select('id')
      .eq('user_id', user.id)
      .eq('ministry_id', ministryId)
      .maybeSingle()
    if (leaderRow) return { userId: user.id, role }
  }

  throw new Error('forbidden')
}

export async function solicitarHospedagemObreiro(params: {
  slug: string
  organizationId: string
  ministryId: string | null
  staffApplicationId: string
  guestName: string
  arrivalDate: string
  departureDate?: string | null
  notes: string | null
}) {
  const { userId, role } = await assertCanHandoffHospedagem(params.organizationId, params.ministryId)
  const sb = createAdminClient()

  const { data: existing } = await sb
    .from('service_requests')
    .select('id')
    .eq('staff_application_id', params.staffApplicationId)
    .eq('request_type', 'hospedagem_obreiro')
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
      request_type: 'hospedagem_obreiro',
      subject: `Hospedagem — ${params.guestName}`,
      description: params.notes,
      staff_application_id: params.staffApplicationId,
      requested_arrival_date: params.arrivalDate,
      requested_departure_date: params.departureDate || null,
    })
  }

  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.staffApplicationId}`)
  revalidatePath(`/${params.slug}/inscricoes`)
  revalidatePath(`/${params.slug}/pendentes`)
}

export async function pularHospedagem(params: {
  staffApplicationId: string
  organizationId: string
  slug: string
  reason: string
}) {
  if (!params.reason.trim()) throw new Error('Justificativa obrigatória')
  const userId = await assertDh(params.organizationId)
  const sb = createAdminClient()
  await sb.from('staff_applications').update({
    hospedagem_skip_reason: params.reason.trim(),
    hospedagem_skipped_by: userId,
    hospedagem_skipped_at: new Date().toISOString(),
  }).eq('id', params.staffApplicationId)
  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.staffApplicationId}`)
}

// Desfaz a marcação de "não vai se hospedar na base" — volta a liberar a
// solicitação normal à hospitalidade. A pessoa pode mudar de ideia (ou o DH
// ter marcado errado) depois de já ter pulado a etapa.
export async function reverterSkipHospedagem(params: {
  staffApplicationId: string
  organizationId: string
  slug: string
}) {
  await assertDh(params.organizationId)
  const sb = createAdminClient()
  await sb.from('staff_applications').update({
    hospedagem_skip_reason: null,
    hospedagem_skipped_by: null,
    hospedagem_skipped_at: null,
  }).eq('id', params.staffApplicationId)
  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.staffApplicationId}`)
}

export async function criarAlocacaoObreiro(params: {
  slug: string
  organizationId: string
  ministryId: string | null
  staffApplicationId: string
  personId: string | null
  guestName: string
  roomId: string
  bedId: string | null
  checkIn: string
  checkOut: string
  notes: string | null
}) {
  const { userId } = await assertCanHandoffHospedagem(params.organizationId, params.ministryId)
  const { createAllocation } = await import('@/app/[slug]/(admin)/hospedagem/actions')
  await createAllocation({
    organizationId: params.organizationId,
    roomId: params.roomId,
    bedId: params.bedId,
    reservationId: null,
    personId: params.personId,
    guestName: params.guestName,
    guestType: 'obreiro',
    checkIn: params.checkIn,
    checkOut: params.checkOut,
    notes: params.notes,
    createdBy: userId,
  })
  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.staffApplicationId}`)
}

export async function updateBackgroundCheck(params: {
  id: string
  organizationId: string
  slug: string
  staffApplicationId: string
  status: string
  notes: string
  issuedAt: string
  expiresAt: string
  flaggedConcern: boolean
}) {
  const userId = await assertCanManage(params.organizationId)
  const sb = createAdminClient()
  // Certidão só fica "Aprovado" com o arquivo anexado (migration 196). A tela
  // já não deixa escolher; aqui é a garantia.
  if (params.status === 'aprovado') {
    const { data: current } = await sb.from('background_checks')
      .select('check_type, document_path').eq('id', params.id).eq('organization_id', params.organizationId).maybeSingle()
    if (current && requiresDocument(current.check_type) && !current.document_path) {
      throw new Error('Anexe a certidão antes de marcar como aprovado.')
    }
  }
  await sb.from('background_checks').update({
    status: params.status,
    notes: params.notes || null,
    issued_at: params.issuedAt || null,
    expires_at: params.expiresAt || null,
    flagged_concern: params.flaggedConcern,
    reviewed_by: userId,
    reviewed_at: new Date().toISOString(),
  }).eq('id', params.id).eq('organization_id', params.organizationId)
  // Sem revalidatePath aqui de propósito: a página inteira (docs com signed
  // URL, referências, hospedagem etc.) é pesada pra recarregar a cada campo
  // salvo, e a linha já reflete o valor salvo via estado local no client. Só
  // o stepper no topo (que depende do status geral dos checks) fica
  // potencialmente desatualizado até o client disparar um refresh à parte.
}

export async function addBackgroundCheck(params: {
  organizationId: string
  slug: string
  staffApplicationId: string
  personId: string | null
  checkType: string
  country: string
}) {
  await assertCanManage(params.organizationId)
  const sb = createAdminClient()
  // Devolve a linha criada: o card passa a editar o id de verdade (antes
  // ganhava um id temporário e as mudanças nele não eram salvas).
  const { data, error } = await sb.from('background_checks').insert({
    organization_id: params.organizationId,
    staff_application_id: params.staffApplicationId,
    person_id: params.personId,
    check_type: params.checkType,
    country: params.country || null,
  }).select('id, check_type, country, status, issued_at, expires_at, notes, flagged_concern').single()
  if (error) throw new Error('Não foi possível adicionar a verificação.')
  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.staffApplicationId}`)
  return data as SeededBackgroundCheck
}

const CERTIDAO_BUCKET = 'staff-application-documents'
const CERTIDAO_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const THUMB_MIMES = ['image/webp', 'image/jpeg', 'image/png']
const CERTIDAO_MAX = 10 * 1024 * 1024
const THUMB_MAX = 400 * 1024

export type CertidaoAnexada = {
  document_name: string
  document_mime: string
  document_size: number
  document_original_size: number | null
  document_uploaded_at: string
  document_url: string | null
  document_thumb_url: string | null
  // Atestado da PF em PDF: número lido do arquivo e as datas, se foram
  // preenchidas a partir dele (ver lib/background-checks/certidaoCode).
  document_code: string | null
  issued_at: string | null
  expires_at: string | null
}

function extForMime(mime: string) {
  return mime === 'application/pdf' ? 'pdf' : mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg'
}

// Anexa (ou troca) a certidão de uma verificação. O arquivo chega já
// reduzido pelo aparelho (lib/files/compressDocument), com a miniatura à
// parte. O arquivo antigo é apagado depois que o novo está salvo.
export async function enviarCertidaoAntecedentes(formData: FormData): Promise<{ error: string } | { ok: true; document: CertidaoAnexada }> {
  const checkId = String(formData.get('check_id') ?? '')
  const organizationId = String(formData.get('organization_id') ?? '')
  const file = formData.get('file')
  const thumb = formData.get('thumb')
  const originalSize = Number(formData.get('original_size') ?? 0) || null
  if (!checkId || !organizationId || !(file instanceof File) || file.size === 0) return { error: 'Escolha o arquivo da certidão.' }
  if (!CERTIDAO_MIMES.includes(file.type)) return { error: 'Envie a certidão em PDF ou foto (JPG, PNG ou WebP).' }
  if (file.size > CERTIDAO_MAX) return { error: 'O arquivo passou de 10 MB, mesmo depois de reduzido.' }

  let userId: string
  try { userId = await assertCanManage(organizationId) } catch { return { error: 'Você não tem permissão para anexar certidões.' } }

  const sb = createAdminClient()
  const { data: check } = await sb.from('background_checks')
    .select('id, check_type, issued_at, expires_at, document_path, document_thumb_path')
    .eq('id', checkId).eq('organization_id', organizationId).maybeSingle()
  if (!check) return { error: 'Verificação não encontrada.' }

  // Número da certidão (e emissão/validade, se vazias) lido do próprio PDF.
  const codeFields = shouldReadPfCode(check.check_type, file.type)
    ? certidaoUpdateFields(await extractPfCertidaoFromPdf(new Uint8Array(await file.arrayBuffer())), check)
    : { document_code: null as string | null }

  const stamp = Date.now()
  const base = `antecedentes/${organizationId}/${checkId}/${stamp}`
  const path = `${base}.${extForMime(file.type)}`
  const { error: upErr } = await sb.storage.from(CERTIDAO_BUCKET).upload(path, file, { contentType: file.type, upsert: false })
  if (upErr) return { error: 'Não foi possível salvar o arquivo. Tente de novo.' }

  let thumbPath: string | null = null
  if (thumb instanceof File && thumb.size > 0 && thumb.size <= THUMB_MAX && THUMB_MIMES.includes(thumb.type)) {
    const tp = `${base}_miniatura.${extForMime(thumb.type)}`
    const { error: thumbErr } = await sb.storage.from(CERTIDAO_BUCKET).upload(tp, thumb, { contentType: thumb.type, upsert: false })
    if (!thumbErr) thumbPath = tp
  }

  const uploadedAt = new Date().toISOString()
  const name = file.name.slice(0, 200) || `certidao.${extForMime(file.type)}`
  const { error: updErr } = await sb.from('background_checks').update({
    document_path: path,
    document_thumb_path: thumbPath,
    document_name: name,
    document_mime: file.type,
    document_size: file.size,
    document_original_size: originalSize,
    document_uploaded_at: uploadedAt,
    document_uploaded_by: userId,
    ...codeFields,
  }).eq('id', checkId).eq('organization_id', organizationId)
  if (updErr) {
    await sb.storage.from(CERTIDAO_BUCKET).remove([path, ...(thumbPath ? [thumbPath] : [])])
    return { error: 'Não foi possível registrar a certidão. Tente de novo.' }
  }

  // Só apaga o que foi anexado aqui; a certidão que veio do formulário da
  // pessoa continua nos documentos da inscrição.
  const old = [check.document_path, check.document_thumb_path].filter((p): p is string => !!p && p.startsWith('antecedentes/'))
  if (old.length) await sb.storage.from(CERTIDAO_BUCKET).remove(old)

  const toSign = [path, ...(thumbPath ? [thumbPath] : [])]
  const { data: signed } = await sb.storage.from(CERTIDAO_BUCKET).createSignedUrls(toSign, 60 * 60)
  const urlOf = (p: string | null) => (p ? signed?.find(s => s.path === p)?.signedUrl ?? null : null)

  return {
    ok: true,
    document: {
      document_name: name,
      document_mime: file.type,
      document_size: file.size,
      document_original_size: originalSize,
      document_uploaded_at: uploadedAt,
      document_url: urlOf(path),
      document_thumb_url: urlOf(thumbPath),
      document_code: codeFields.document_code || null,
      issued_at: 'issued_at' in codeFields ? codeFields.issued_at ?? null : check.issued_at,
      expires_at: 'expires_at' in codeFields ? codeFields.expires_at ?? null : check.expires_at,
    },
  }
}

// Número da certidão digitado pelo DH, quando não deu para ler do arquivo
// (foto ou PDF escaneado) ou para corrigir. Vazio apaga.
export async function salvarNumeroCertidao(params: { organizationId: string; checkId: string; code: string }): Promise<{ error: string } | { ok: true; code: string | null }> {
  const code = params.code.replace(/\D/g, '')
  if (code && (code.length < 6 || code.length > 20)) return { error: 'O número da certidão tem só algarismos (de 6 a 20).' }
  try { await assertCanManage(params.organizationId) } catch { return { error: 'Você não tem permissão para editar antecedentes.' } }
  const sb = createAdminClient()
  const { error } = await sb.from('background_checks').update({ document_code: code || null })
    .eq('id', params.checkId).eq('organization_id', params.organizationId)
  if (error) return { error: 'Não foi possível salvar o número. Tente de novo.' }
  return { ok: true, code: code || null }
}

// Link temporário da certidão (e da miniatura) para abrir na hora — usado
// onde a tela não assina as URLs de antemão (cartão da lista de inscrições).
export async function linkCertidaoAntecedentes(params: { organizationId: string; checkId: string }): Promise<{ url: string | null; thumbUrl: string | null }> {
  await assertCanManage(params.organizationId)
  const sb = createAdminClient()
  const { data: check } = await sb.from('background_checks')
    .select('document_path, document_thumb_path')
    .eq('id', params.checkId).eq('organization_id', params.organizationId).maybeSingle()
  const paths = [check?.document_path, check?.document_thumb_path].filter((p): p is string => !!p)
  if (!paths.length) return { url: null, thumbUrl: null }
  const { data: signed } = await sb.storage.from(CERTIDAO_BUCKET).createSignedUrls(paths, 60 * 60)
  const urlOf = (p: string | null | undefined) => (p ? signed?.find(s => s.path === p)?.signedUrl ?? null : null)
  return { url: urlOf(check?.document_path), thumbUrl: urlOf(check?.document_thumb_path) }
}

// Candidatura sem nenhuma verificação (envio antigo que caiu no bug do
// insert em lote, ver lib/background-checks/defaults): o DH cria a lista
// padrão com um clique, direto do card em /inscricoes ou da tela de detalhes.
export async function criarChecklistPadrao(params: {
  organizationId: string
  slug: string
  staffApplicationId: string
}) {
  await assertCanManage(params.organizationId)
  const sb = createAdminClient()
  const { data: app } = await sb.from('staff_applications')
    .select('id, organization_id, person_id, form_data')
    .eq('id', params.staffApplicationId)
    .eq('organization_id', params.organizationId)
    .single()
  if (!app) throw new Error('Candidatura não encontrada.')
  const created = await seedDefaultBackgroundChecks(sb, app)
  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.staffApplicationId}`)
  return created
}

// Readmissão: a liderança valida o retorno de quem já foi obreiro (o envio
// do formulário só conta como validação quando quem enviou já era líder do
// destino, ver staffApplicationInvite). Pode validar o líder do
// ministério/escola de destino ou a liderança da base.
export async function validarReadmissaoLider(formData: FormData) {
  const id = formData.get('id') as string
  const organizationId = formData.get('organization_id') as string
  const slug = formData.get('slug') as string
  const leaderWord = ((formData.get('leader_word') as string | null) ?? '').trim() || null
  const leaderWordShared = formData.get('leader_word_shared') === 'on'
  if (!id || !organizationId || !slug) return

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('unauthorized')
  const sb = createAdminClient()
  const { data: app } = await sb.from('staff_applications')
    .select('ministry_id, school_id, leader_accepted_at')
    .eq('id', id).eq('organization_id', organizationId).maybeSingle()
  if (!app || app.leader_accepted_at) return

  const { data: orgUsers } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)
  const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const role = memberships.find(m => m.roles?.name === 'superadmin')?.roles?.name
    ?? memberships.find(m => m.organization_id === organizationId)?.roles?.name
    ?? ''
  let allowed = ['superadmin', 'admin_base', 'lider_base'].includes(role)
  if (!allowed && app.ministry_id) {
    const { count } = await sb.from('ministry_leaders').select('id', { count: 'exact', head: true }).eq('ministry_id', app.ministry_id).eq('user_id', user.id)
    allowed = (count ?? 0) > 0
  }
  if (!allowed && app.school_id) {
    const { count } = await sb.from('school_leaders').select('id', { count: 'exact', head: true }).eq('school_id', app.school_id).eq('user_id', user.id)
    allowed = (count ?? 0) > 0
  }
  if (!allowed) throw new Error('forbidden')

  await sb.from('staff_applications').update({
    leader_accepted_at: new Date().toISOString(),
    leader_accepted_by: user.id,
    ...(leaderWord ? { leader_word: leaderWord, leader_word_shared: leaderWordShared } : {}),
  }).eq('id', id)
  revalidatePath(`/${slug}/inscricoes/formulario-obreiro/${id}`)
}

// Lápis de cada seção na tela da candidatura: salva só os campos daquela
// seção. Só DH (ver assertCanEditStaffApplicationData); a lista de campos
// aceitos vem de SECTIONS, então o form não consegue gravar chave arbitrária.
export async function editarSecaoObreiro(
  params: { slug: string; organizationId: string; applicationId: string; sectionKey: string },
  formData: FormData
): Promise<{ error?: string }> {
  let userId: string
  try {
    userId = await assertCanEditStaffApplicationData(params.organizationId)
  } catch {
    return { error: 'Só o DH pode editar o formulário.' }
  }

  const idx = Number(params.sectionKey.replace(/^s/, '')) - 1
  const section = SECTIONS[idx]
  if (!section) return { error: 'Seção inválida.' }

  const fields: Record<string, string> = {}
  for (const field of section.fields) {
    if (field.readOnly) continue
    const raw = formData.get(field.key)
    if (typeof raw === 'string') fields[field.key] = raw.trim()
  }

  const result = await saveStaffApplicationFields({
    organizationId: params.organizationId,
    applicationId: params.applicationId,
    userId,
    updates: { [params.sectionKey]: fields },
  })
  if (result.error) return result

  revalidatePath(`/${params.slug}/inscricoes/formulario-obreiro/${params.applicationId}`)
  return {}
}
