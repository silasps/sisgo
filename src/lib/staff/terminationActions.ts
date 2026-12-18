'use server'

import { randomBytes } from 'crypto'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { getMySchools, getMyMinistries, getLinkedMinistryIds } from '@/lib/auth/unit-access'
import {
  getServingUnits, getOpenTerminationForPerson, getTerminationRequestById, concludeTermination,
} from './termination'
import { TERMINATION_REASON_LABELS } from './terminationPolicy'
import { isLeaveKind, REQUEST_KIND_LABEL, type RequestKind } from './leavePolicy'
import { getOpenLeave, startLeave, validateLeaveEnd } from './leave'
import { parseExitAnswers, computeExitFlags } from './exitInterview'
import { getRecipientUserIds } from '@/lib/notifications/recipients'
import { sendNoticeEmail, emailsOfUsers } from '@/lib/email/sendNoticeEmail'
import {
  getIdentityOptions, saveIdentityData, isLinkVerified, markLinkVerified, checkIdentity, wrongAttemptMessage,
  MAX_VERIFY_ATTEMPTS,
} from './terminationLink'

// Ações do processo de desligamento (ver lib/staff/termination.ts).
type Result = { ok: true } | { error: string }
const MANAGEMENT = ['superadmin', 'admin_base', 'lider_base', 'dh']

async function actor(orgId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Sessão expirada — entre de novo.')
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, orgId)
  return { userId: user.id, role: role ?? '', ctx: { userId: user.id, orgId, role: role ?? '', preview } }
}

/** Gestão sempre; líder só de uma unidade onde a pessoa serve (escola+ministério vinculados juntos). */
async function canLeadPerson(orgId: string, personId: string): Promise<{ userId: string; ok: boolean; isManagement: boolean }> {
  const a = await actor(orgId)
  if (MANAGEMENT.includes(a.role)) return { userId: a.userId, ok: true, isManagement: true }
  const [schools, ministries, units] = await Promise.all([getMySchools(a.ctx), getMyMinistries(a.ctx), getServingUnits(orgId, personId)])
  const ledSchools = schools.filter(s => s.link === 'lider').map(s => s.id)
  const ledMinistries = new Set([
    ...ministries.filter(m => m.link === 'lider').map(m => m.id),
    ...(await getLinkedMinistryIds(orgId, ledSchools)),
  ])
  const ok = units.some(u => (u.type === 'school' ? ledSchools.includes(u.id) : ledMinistries.has(u.id)))
  return { userId: a.userId, ok, isManagement: false }
}

async function myPersonId(orgId: string, userId: string): Promise<{ personId: string; profileId: string } | null> {
  const { data } = await createAdminClient().from('staff_profiles').select('id, person_id')
    .eq('organization_id', orgId).eq('user_id', userId).eq('active', true).limit(1).maybeSingle()
  return data ? { personId: data.person_id, profileId: data.id } : null
}

/** Tipo + data de fim + quarto, validados (afastamento/desligamento temporário vão até 3 meses). */
function parseKind(fd: FormData, fallback: RequestKind = 'definitivo'):
  { kind: RequestKind; leaveEndsOn: string | null; keepRoom: boolean | null } | { error: string } {
  const raw = (fd.get('kind') as string | null) || fallback
  const kind: RequestKind = raw === 'desligamento_temporario' || raw === 'afastamento' ? raw : 'definitivo'
  if (!isLeaveKind(kind)) return { kind, leaveEndsOn: null, keepRoom: null }
  const leaveEndsOn = (fd.get('leave_ends_on') as string | null) || null
  const endError = validateLeaveEnd(leaveEndsOn)
  if (endError) return { error: endError }
  return { kind, leaveEndsOn, keepRoom: kind === 'afastamento' ? fd.get('keep_room') !== 'nao' : false }
}

/** Respostas do formulário de saída (Minha conta ou link), validadas. */
type FormAnswers = {
  reason_category: string; reason_text: string | null; talked_to_leader: boolean
  agrees_with_leadership: string; desired_last_day: string | null; declaration_accepted: true
}
function parseFormAnswers(fd: FormData): FormAnswers | { error: string } {
  const reasonCategory = fd.get('reason_category') as string | null
  const talked = fd.get('talked_to_leader') as string | null
  const agrees = fd.get('agrees_with_leadership') as string | null
  if (!reasonCategory || !TERMINATION_REASON_LABELS[reasonCategory]) return { error: 'Escolha o motivo.' }
  if (talked !== 'sim' && talked !== 'nao') return { error: 'Responda se já conversou com sua liderança.' }
  if (!agrees || !['sim', 'em_parte', 'nao'].includes(agrees)) return { error: 'Responda se está de acordo com a liderança.' }
  if (fd.get('declaration') !== 'on') return { error: 'Marque a declaração para enviar.' }
  return {
    reason_category: reasonCategory,
    reason_text: ((fd.get('reason_text') as string | null) ?? '').trim() || null,
    talked_to_leader: talked === 'sim',
    agrees_with_leadership: agrees,
    desired_last_day: (fd.get('desired_last_day') as string | null) || null,
    declaration_accepted: true as const,
  }
}

const newFormToken = () => randomBytes(18).toString('hex')
const kindWord = (kind: RequestKind) => REQUEST_KIND_LABEL[kind].toLowerCase()

function revalidateAll(slug: string, personId?: string) {
  revalidatePath(`/${slug}/conta`)
  revalidatePath(`/${slug}/processos`)
  if (personId) revalidatePath(`/${slug}/pessoas/${personId}/acesso`)
}

/** Obreiro envia o formulário de desligamento (novo pedido ou o que o líder iniciou). */
export async function enviarFormularioDesligamento(orgId: string, slug: string, fd: FormData): Promise<Result> {
  const a = await actor(orgId)
  const me = await myPersonId(orgId, a.userId)
  if (!me) return { error: 'Só quem serve como obreiro na base pode solicitar desligamento.' }
  if (await getOpenLeave(orgId, me.personId)) return { error: 'Você já está em um período de afastamento — fale com o DH.' }

  const answers = parseFormAnswers(fd)
  if ('error' in answers) return answers
  const db = createAdminClient()
  const open = await getOpenTerminationForPerson(orgId, me.personId)
  if (open && open.status !== 'aguardando_formulario') return { error: 'Você já tem um pedido de desligamento em andamento.' }
  // Iniciado pelo líder: o tipo é o que ele escolheu; a data de fim a pessoa confirma.
  const parsedKind = parseKind(fd, open?.kind)
  if ('error' in parsedKind) return parsedKind
  const kindFields = open
    ? { leave_ends_on: parsedKind.kind === open.kind ? parsedKind.leaveEndsOn : open.leaveEndsOn, keep_room: parsedKind.keepRoom }
    : { kind: parsedKind.kind, leave_ends_on: parsedKind.leaveEndsOn, keep_room: parsedKind.keepRoom }
  const now = new Date().toISOString()
  const form = {
    ...kindFields,
    ...answers,
    form_submitted_at: now,
    form_submitted_by: a.userId,
    updated_at: now,
  }

  if (open) {
    // Iniciado pelo líder: o OK dele já está dado — vai direto pro DH.
    await db.from('staff_termination_requests').update({ ...form, status: 'aguardando_dh' }).eq('id', open.id)
  } else {
    const units = await getServingUnits(orgId, me.personId)
    const main = units[0]
    const { error } = await db.from('staff_termination_requests').insert({
      ...form,
      organization_id: orgId,
      person_id: me.personId,
      staff_profile_id: me.profileId,
      origin: 'obreiro',
      requested_by: a.userId,
      school_id: main?.type === 'school' ? main.id : null,
      ministry_id: main?.type === 'ministry' ? main.id : null,
      // Sem unidade (obreiro da base): não há líder de unidade — vai pro DH.
      status: main ? 'aguardando_lider' : 'aguardando_dh',
    })
    if (error) return { error: 'Não foi possível enviar agora. Tente de novo.' }
  }
  revalidateAll(slug, me.personId)
  return { ok: true }
}

/** Líder inicia o desligamento de alguém da unidade — o obreiro recebe o aviso para enviar o formulário. */
export async function iniciarDesligamentoLider(orgId: string, slug: string, personId: string, notes: string, kindFd?: FormData): Promise<Result> {
  const p = await canLeadPerson(orgId, personId)
  if (!p.ok) return { error: 'Você não lidera uma unidade onde essa pessoa serve.' }
  if (!notes.trim()) return { error: 'Explique o motivo — o DH e o obreiro vão ver.' }
  if (await getOpenTerminationForPerson(orgId, personId)) return { error: 'Essa pessoa já tem um desligamento em andamento.' }
  if (await getOpenLeave(orgId, personId)) return { error: 'Essa pessoa já está em afastamento ou desligamento temporário.' }
  const parsedKind = parseKind(kindFd ?? new FormData())
  if ('error' in parsedKind) return parsedKind
  const db = createAdminClient()
  const units = await getServingUnits(orgId, personId)
  const main = units[0]
  const { data: profile } = await db.from('staff_profiles').select('id').eq('organization_id', orgId).eq('person_id', personId).limit(1).maybeSingle()
  const now = new Date().toISOString()
  const { error } = await db.from('staff_termination_requests').insert({
    organization_id: orgId,
    person_id: personId,
    staff_profile_id: profile?.id ?? null,
    origin: 'lider',
    requested_by: p.userId,
    school_id: main?.type === 'school' ? main.id : null,
    ministry_id: main?.type === 'ministry' ? main.id : null,
    status: 'aguardando_formulario',
    kind: parsedKind.kind,
    leave_ends_on: parsedKind.leaveEndsOn,
    keep_room: parsedKind.keepRoom,
    leader_reviewed_by: p.userId,
    leader_reviewed_at: now,
    leader_notes: notes.trim(),
    form_token: newFormToken(),
  })
  if (error) return { error: 'Não foi possível iniciar agora. Tente de novo.' }
  revalidateAll(slug, personId)
  return { ok: true }
}

/**
 * DH inicia e manda o link (/desligamento/[token]) para a pessoa preencher o
 * formulário sem login — e responder a entrevista de saída em seguida. O
 * pedido vai direto pro DH; o líder da unidade só é avisado.
 */
export async function iniciarDesligamentoDH(orgId: string, slug: string, personId: string, fd: FormData): Promise<{ ok: true; formToken: string } | { error: string }> {
  const a = await actor(orgId)
  if (!MANAGEMENT.includes(a.role)) return { error: 'Só a gestão (DH) pode gerar o link de desligamento.' }
  if (await getOpenTerminationForPerson(orgId, personId)) return { error: 'Essa pessoa já tem um desligamento em andamento.' }
  if (await getOpenLeave(orgId, personId)) return { error: 'Essa pessoa já está em afastamento ou desligamento temporário.' }
  const parsedKind = parseKind(fd)
  if ('error' in parsedKind) return parsedKind
  // O link é pessoal: a pessoa confirma CPF ou data de nascimento antes de
  // preencher. Sem nenhum dos dois na ficha, o DH informa aqui.
  const saved = await saveIdentityData(personId, fd)
  if ('error' in saved) return saved
  const identity = await getIdentityOptions(personId)
  if (!identity.cpf && !identity.birth) return { error: 'Informe o CPF ou a data de nascimento — é o que garante que só essa pessoa consiga preencher.' }
  const db = createAdminClient()
  const units = await getServingUnits(orgId, personId)
  const main = units[0]
  const [{ data: profile }, { data: person }] = await Promise.all([
    db.from('staff_profiles').select('id').eq('organization_id', orgId).eq('person_id', personId).limit(1).maybeSingle(),
    db.from('people').select('full_name').eq('id', personId).maybeSingle(),
  ])
  const formToken = newFormToken()
  const { data: created, error } = await db.from('staff_termination_requests').insert({
    organization_id: orgId,
    person_id: personId,
    staff_profile_id: profile?.id ?? null,
    origin: 'dh',
    requested_by: a.userId,
    school_id: main?.type === 'school' ? main.id : null,
    ministry_id: main?.type === 'ministry' ? main.id : null,
    status: 'aguardando_formulario',
    kind: parsedKind.kind,
    leave_ends_on: parsedKind.leaveEndsOn,
    keep_room: parsedKind.keepRoom,
    form_token: formToken,
  }).select('id').single()
  if (error || !created) return { error: 'Não foi possível gerar o link agora. Tente de novo.' }

  // Aviso ao líder da unidade (só informativo — quem conclui é o DH).
  if (main) {
    const schoolId = main.type === 'school' ? main.id : null
    const ministryId = main.type === 'ministry' ? main.id : null
    const personName = person?.full_name ?? 'Um obreiro'
    await db.from('notification_events').insert({
      event_type: 'staff_termination_info',
      payload: {
        organization_id: orgId,
        record_id: created.id,
        school_id: schoolId ?? undefined,
        ministry_id: ministryId ?? undefined,
        person_name: personName,
        kind: parsedKind.kind,
      },
    })
    const leaderIds = (await getRecipientUserIds('staff_termination_info', orgId, schoolId, ministryId)).filter(id => id !== a.userId)
    await sendNoticeEmail({
      organizationId: orgId,
      to: await emailsOfUsers(leaderIds),
      subject: `${REQUEST_KIND_LABEL[parsedKind.kind]} de ${personName}`,
      title: `${REQUEST_KIND_LABEL[parsedKind.kind]} iniciado pelo DH`,
      paragraphs: [
        `O DH iniciou o ${kindWord(parsedKind.kind)} de ${personName} (${main.name}).`,
        `${personName.split(' ')[0]} vai preencher o formulário por um link e, depois, o DH conclui. Você não precisa fazer nada — se quiser conversar sobre isso, fale com o DH.`,
      ],
      cta: { url: `https://www.sisgomission.com/${slug}/${main.type === 'school' ? 'escolas' : 'ministerios'}/${main.id}/equipe`, label: 'Ver a equipe' },
    })
  }
  revalidateAll(slug, personId)
  return { ok: true, formToken }
}

/** Manda o link do formulário por e-mail para a pessoa (DH ou líder da unidade). */
export async function enviarLinkDesligamentoPorEmail(orgId: string, slug: string, requestId: string): Promise<Result> {
  const req = await getTerminationRequestById(orgId, requestId)
  if (!req || req.status !== 'aguardando_formulario' || !req.formToken) return { error: 'Esse pedido não está mais esperando o formulário.' }
  if (!(await canLeadPerson(orgId, req.personId)).ok) return { error: 'Sem permissão.' }
  const db = createAdminClient()
  const [{ data: contacts }, { data: profiles }] = await Promise.all([
    db.from('person_contacts').select('type, value, is_primary').eq('person_id', req.personId).eq('type', 'email'),
    db.from('staff_profiles').select('user_id').eq('organization_id', orgId).eq('person_id', req.personId),
  ])
  const list = (contacts ?? []) as { value: string; is_primary: boolean }[]
  let email = (list.find(c => c.is_primary) ?? list[0])?.value ?? null
  if (!email) {
    const userIds = (profiles ?? []).map(p => p.user_id).filter((id): id is string => !!id)
    email = (await emailsOfUsers(userIds))[0] ?? null
  }
  if (!email) return { error: 'Essa pessoa não tem e-mail cadastrado — mande o link pelo WhatsApp.' }
  const word = kindWord(req.kind)
  const res = await sendNoticeEmail({
    organizationId: orgId,
    to: [email],
    subject: `Formulário de ${word}`,
    title: `Formulário de ${word}`,
    paragraphs: [
      `Olá, ${req.personName.split(' ')[0]}!`,
      `Para seguir com o seu ${word}, preencha o formulário no link abaixo. São perguntas rápidas e não precisa entrar no sistema.`,
      req.kind === 'definitivo' ? 'Logo depois, na mesma tela, queremos ouvir como foi a sua experiência servindo aqui. As respostas são sigilosas: só a liderança da base vê.' : '',
    ].filter(Boolean),
    cta: { url: `https://www.sisgomission.com/${slug}/desligamento/${req.formToken}`, label: 'Preencher o formulário' },
  })
  if (!res.success) return { error: res.error === 'quota_atingida' ? 'A cota de e-mails do dia acabou — mande pelo WhatsApp.' : 'Não foi possível enviar o e-mail agora.' }
  return { ok: true }
}

/**
 * Formulário pelo link (sem login). Vai direto pro DH; no desligamento
 * definitivo já cria a entrevista de saída, que a pessoa responde em seguida
 * na mesma tela (ganha o termination_id quando o DH concluir).
 */
export async function enviarFormularioDesligamentoPorLink(slug: string, token: string, fd: FormData): Promise<{ ok: true; interviewToken: string | null } | { error: string }> {
  const db = createAdminClient()
  const { data: req } = await db.from('staff_termination_requests')
    .select('id, organization_id, person_id, status, kind, leave_ends_on')
    .eq('form_token', token).maybeSingle()
  if (!req) return { error: 'Link inválido.' }
  if (req.status !== 'aguardando_formulario') return { error: 'Esse formulário já foi enviado ou o processo foi encerrado.' }
  if (!(await isLinkVerified('form', req.organization_id, token, req.person_id))) return { error: 'Confirme quem você é antes de enviar — recarregue a página.' }
  const answers = parseFormAnswers(fd)
  if ('error' in answers) return answers
  const parsedKind = parseKind(fd, req.kind)
  if ('error' in parsedKind) return parsedKind
  const now = new Date().toISOString()
  // O tipo é o que o DH/líder escolheu; a data de fim a pessoa confirma.
  const { data: updated } = await db.from('staff_termination_requests').update({
    ...answers,
    leave_ends_on: parsedKind.kind === req.kind ? parsedKind.leaveEndsOn : req.leave_ends_on,
    keep_room: parsedKind.keepRoom,
    form_submitted_at: now,
    form_submitted_by: null,
    status: 'aguardando_dh',
    updated_at: now,
  }).eq('id', req.id).eq('status', 'aguardando_formulario').select('id')
  if (!updated?.length) return { error: 'Esse formulário já foi enviado.' }

  let interviewToken: string | null = null
  if (req.kind === 'definitivo') {
    const { data: existing } = await db.from('staff_exit_interviews').select('token').eq('request_id', req.id).maybeSingle()
    if (existing) interviewToken = existing.token
    else {
      const { data: interview } = await db.from('staff_exit_interviews').insert({
        organization_id: req.organization_id,
        request_id: req.id,
        person_id: req.person_id,
        token: randomBytes(18).toString('hex'),
      }).select('token').single()
      interviewToken = interview?.token ?? null
    }
  }
  revalidateAll(slug, req.person_id)
  return { ok: true, interviewToken }
}

/** Link pessoal: a pessoa confirma CPF ou data de nascimento (5 tentativas). */
export async function verificarIdentidadeDesligamento(slug: string, token: string, fd: FormData): Promise<Result> {
  const db = createAdminClient()
  const { data: req } = await db.from('staff_termination_requests')
    .select('id, person_id, status, form_verify_attempts').eq('form_token', token).maybeSingle()
  if (!req || !['aguardando_formulario', 'aguardando_dh', 'concluido'].includes(req.status)) return { error: 'Esse link não está mais valendo.' }
  if (req.form_verify_attempts >= MAX_VERIFY_ATTEMPTS) return { error: 'Muitas tentativas. Peça um novo link ao DH.' }
  const check = await checkIdentity(req.person_id, fd)
  if (check === 'vazio') return { error: 'Informe o CPF ou a data de nascimento.' }
  if (check === 'errado') {
    const attempts = req.form_verify_attempts + 1
    await db.from('staff_termination_requests').update({ form_verify_attempts: attempts }).eq('id', req.id)
    return { error: wrongAttemptMessage(attempts, MAX_VERIFY_ATTEMPTS) }
  }
  await markLinkVerified('form', slug, token)
  return { ok: true }
}

/** Entrevista de saída avulsa: mesma confirmação (5 tentativas). */
export async function verificarIdentidadeEntrevista(slug: string, token: string, fd: FormData): Promise<Result> {
  const db = createAdminClient()
  const { data: interview } = await db.from('staff_exit_interviews')
    .select('id, person_id, status, verify_attempts').eq('token', token).maybeSingle()
  if (!interview) return { error: 'Link inválido.' }
  if (interview.status === 'respondida') return { error: 'Essa entrevista já foi respondida. Obrigado!' }
  if (interview.verify_attempts >= MAX_VERIFY_ATTEMPTS) return { error: 'Muitas tentativas. Peça um novo link ao DH.' }
  const check = await checkIdentity(interview.person_id, fd)
  if (check === 'vazio') return { error: 'Informe o CPF ou a data de nascimento.' }
  if (check === 'errado') {
    const attempts = interview.verify_attempts + 1
    await db.from('staff_exit_interviews').update({ verify_attempts: attempts }).eq('id', interview.id)
    return { error: wrongAttemptMessage(attempts, MAX_VERIFY_ATTEMPTS) }
  }
  await markLinkVerified('interview', slug, token)
  return { ok: true }
}

/** DH gera outro link da entrevista (o anterior para de funcionar; zera as tentativas). */
export async function gerarNovoLinkEntrevista(orgId: string, slug: string, personId: string, terminationId: string): Promise<Result> {
  const a = await actor(orgId)
  if (!MANAGEMENT.includes(a.role)) return { error: 'Só a gestão (DH) pode gerar outro link.' }
  const { data } = await createAdminClient().from('staff_exit_interviews')
    .update({ token: newFormToken(), verify_attempts: 0 })
    .eq('organization_id', orgId).eq('termination_id', terminationId).eq('status', 'pendente').select('id')
  if (!data?.length) return { error: 'Essa entrevista não está mais pendente.' }
  revalidatePath(`/${slug}/pessoas/${personId}/desligamento/${terminationId}`)
  return { ok: true }
}

/** Gera outro link (o anterior para de funcionar): link vazou ou travou por tentativas. */
export async function gerarNovoLinkDesligamento(orgId: string, slug: string, requestId: string): Promise<Result> {
  const req = await getTerminationRequestById(orgId, requestId)
  if (!req || req.status !== 'aguardando_formulario') return { error: 'Esse pedido não está mais esperando o formulário.' }
  if (!(await canLeadPerson(orgId, req.personId)).ok) return { error: 'Sem permissão.' }
  await createAdminClient().from('staff_termination_requests')
    .update({ form_token: newFormToken(), form_verify_attempts: 0, updated_at: new Date().toISOString() }).eq('id', requestId)
  revalidateAll(slug, req.personId)
  return { ok: true }
}

/** DH completa o CPF / a data de nascimento na ficha para o link pessoal funcionar. */
export async function salvarIdentidadeParaLink(orgId: string, slug: string, personId: string, fd: FormData): Promise<Result> {
  const a = await actor(orgId)
  if (!MANAGEMENT.includes(a.role)) return { error: 'Só a gestão (DH) pode alterar a ficha.' }
  const saved = await saveIdentityData(personId, fd)
  if ('error' in saved) return saved
  const identity = await getIdentityOptions(personId)
  if (!identity.cpf && !identity.birth) return { error: 'Informe o CPF ou a data de nascimento.' }
  revalidateAll(slug, personId)
  return { ok: true }
}

/** Líder dá o OK no pedido do obreiro → vai pro DH. */
export async function aprovarDesligamentoLider(orgId: string, slug: string, requestId: string, notes: string): Promise<Result> {
  const req = await getTerminationRequestById(orgId, requestId)
  if (!req || req.status !== 'aguardando_lider') return { error: 'Esse pedido não está mais aguardando o líder.' }
  const p = await canLeadPerson(orgId, req.personId)
  if (!p.ok) return { error: 'Você não lidera uma unidade onde essa pessoa serve.' }
  if (!notes.trim()) return { error: 'Escreva uma observação sobre a conversa com o obreiro.' }
  const now = new Date().toISOString()
  await createAdminClient().from('staff_termination_requests').update({
    status: 'aguardando_dh', leader_reviewed_by: p.userId, leader_reviewed_at: now, leader_notes: notes.trim(), updated_at: now,
  }).eq('id', requestId)
  revalidateAll(slug, req.personId)
  return { ok: true }
}

/** Cancela: o próprio obreiro (enquanto aguarda o líder), o líder ou a gestão. */
export async function cancelarDesligamento(orgId: string, slug: string, requestId: string, reason: string): Promise<Result> {
  const req = await getTerminationRequestById(orgId, requestId)
  if (!req || !['aguardando_formulario', 'aguardando_lider', 'aguardando_dh'].includes(req.status)) return { error: 'Esse pedido não está mais em andamento.' }
  const a = await actor(orgId)
  const me = await myPersonId(orgId, a.userId)
  const isOwner = me?.personId === req.personId && req.origin === 'obreiro' && req.status === 'aguardando_lider'
  if (!isOwner && !(await canLeadPerson(orgId, req.personId)).ok) return { error: 'Sem permissão para cancelar.' }
  const now = new Date().toISOString()
  await createAdminClient().from('staff_termination_requests').update({
    status: 'cancelado', cancelled_by: a.userId, cancelled_at: now, cancel_reason: reason.trim() || null, updated_at: now,
  }).eq('id', requestId)
  revalidateAll(slug, req.personId)
  return { ok: true }
}

/**
 * DH conclui. Com pedido em andamento usa as respostas do formulário; sem
 * pedido (desligamento direto, casos excepcionais) usa o que o DH preencher.
 */
export async function concluirDesligamento(orgId: string, slug: string, personId: string, fd: FormData): Promise<{ ok: true; terminationId?: string } | { error: string }> {
  const a = await actor(orgId)
  if (!MANAGEMENT.includes(a.role)) return { error: 'Só a gestão (DH) conclui o desligamento.' }
  const req = await getOpenTerminationForPerson(orgId, personId)
  const useForm = !!req?.formSubmittedAt
  const reasonCategory = useForm ? req!.reasonCategory : (fd.get('reason_category') as string | null)
  if (!reasonCategory) return { error: 'Selecione um motivo.' }
  const extra = ((fd.get('reason_text') as string | null) ?? '').trim() || null

  // Afastamento / desligamento temporário: o DH confirma a data de fim e
  // (no afastamento) se o quarto fica — sem termo, sem encerrar o acesso.
  const parsedKind = parseKind(fd, req?.kind ?? 'definitivo')
  if ('error' in parsedKind) return parsedKind
  if (isLeaveKind(parsedKind.kind)) {
    try {
      await startLeave({
        orgId,
        personId,
        actorId: a.userId,
        requestId: req?.id ?? null,
        kind: parsedKind.kind,
        endsOn: parsedKind.leaveEndsOn!,
        keepRoom: !!parsedKind.keepRoom,
        reasonCategory,
        reasonText: useForm ? [req!.reasonText, extra && `Obs. do DH: ${extra}`].filter(Boolean).join('\n') || null : extra,
      })
      revalidateAll(slug, personId)
      return { ok: true }
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Não foi possível concluir.' }
    }
  }

  try {
    const { terminationId } = await concludeTermination({
      orgId,
      personId,
      actorId: a.userId,
      requestId: req?.id ?? null,
      reasonCategory,
      reasonText: useForm ? [req!.reasonText, extra && `Obs. do DH: ${extra}`].filter(Boolean).join('\n') || null : extra,
      hadPriorConversation: useForm ? !!req!.talkedToLeader : fd.get('had_prior_conversation') === 'on',
      agreesWithLeadership: useForm ? req!.agreesWithLeadership : null,
      lastUnitLabel: ((fd.get('last_unit_label') as string | null) ?? '').trim() || null,
      leaderName: req?.leaderReviewedByName ?? (((fd.get('leader_name') as string | null) ?? '').trim() || null),
    })
    revalidateAll(slug, personId)
    return { ok: true, terminationId }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Não foi possível concluir.' }
  }
}

/** Entrevista de saída (link público, sem login) — ou o DH preenchendo junto com a pessoa. */
export async function responderEntrevistaSaida(token: string, fd: FormData): Promise<Result> {
  const db = createAdminClient()
  const { data: interview } = await db.from('staff_exit_interviews')
    .select('id, status, organization_id, person_id, request_id').eq('token', token).maybeSingle()
  if (!interview) return { error: 'Link inválido.' }
  if (interview.status === 'respondida') return { error: 'Essa entrevista já foi respondida. Obrigado!' }
  // Link pessoal: confirmou no link da entrevista, ou no link do formulário
  // de desligamento (a entrevista vem em seguida, na mesma tela).
  let allowed = await isLinkVerified('interview', interview.organization_id, token, interview.person_id)
  if (!allowed && interview.request_id) {
    const { data: req } = await db.from('staff_termination_requests').select('form_token').eq('id', interview.request_id).maybeSingle()
    allowed = !!req?.form_token && await isLinkVerified('form', interview.organization_id, req.form_token, interview.person_id)
  }
  if (!allowed) return { error: 'Confirme quem você é antes de enviar — recarregue a página.' }
  const parsed = parseExitAnswers(fd)
  if ('error' in parsed) return parsed
  const flags = computeExitFlags(parsed.answers)

  // Quem está logado como gestão está preenchendo junto com a pessoa.
  let filledBy: 'pessoa' | 'dh' = 'pessoa'
  try {
    const a = await actor(interview.organization_id)
    if (MANAGEMENT.includes(a.role)) filledBy = 'dh'
  } catch { /* sem sessão = a própria pessoa */ }

  await db.from('staff_exit_interviews').update({
    status: 'respondida',
    answers: parsed.answers,
    flagged: flags.length > 0,
    flag_reasons: flags,
    filled_by: filledBy,
    answered_at: new Date().toISOString(),
  }).eq('id', interview.id).eq('status', 'pendente')
  return { ok: true }
}
