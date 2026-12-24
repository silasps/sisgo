'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { insertStageAdvance } from '@/lib/pipelineStageAdvance'
import { getOrRegenerateToken } from '@/lib/inscricoes/resendLink'
import { getOrCreateReferenceForm } from '@/lib/staff/referenceForms'
import { seedDefaultBackgroundChecks, type SeededBackgroundCheck } from '@/lib/background-checks/defaults'
import { assertCanEditStaffApplicationData, saveStaffApplicationFields } from '@/lib/staff/staffApplicationEdit'
import { SECTIONS } from './formSections'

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

export async function pularReferenciaPastor(params: {
  staffApplicationId: string
  organizationId: string
  slug: string
  reason: string
}) {
  if (!params.reason.trim()) throw new Error('Justificativa obrigatória')
  const userId = await assertDh(params.organizationId)
  const sb = createAdminClient()
  await sb.from('staff_applications').update({
    pastor_reference_skip_reason: params.reason.trim(),
    pastor_reference_skipped_by: userId,
    pastor_reference_skipped_at: new Date().toISOString(),
  }).eq('id', params.staffApplicationId)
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
  await insertStageAdvance(createAdminClient(), {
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
