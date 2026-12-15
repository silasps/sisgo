'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { getMySchools, getMyMinistries, getLinkedMinistryIds } from '@/lib/auth/unit-access'
import {
  getServingUnits, getOpenTerminationForPerson, getTerminationRequestById, concludeTermination,
} from './termination'
import { TERMINATION_REASON_LABELS } from './terminationPolicy'
import { isLeaveKind, type RequestKind } from './leavePolicy'
import { getOpenLeave, startLeave, validateLeaveEnd } from './leave'
import { parseExitAnswers, computeExitFlags } from './exitInterview'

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

  const reasonCategory = fd.get('reason_category') as string | null
  const talked = fd.get('talked_to_leader') as string | null
  const agrees = fd.get('agrees_with_leadership') as string | null
  if (!reasonCategory || !TERMINATION_REASON_LABELS[reasonCategory]) return { error: 'Escolha o motivo.' }
  if (talked !== 'sim' && talked !== 'nao') return { error: 'Responda se já conversou com sua liderança.' }
  if (!agrees || !['sim', 'em_parte', 'nao'].includes(agrees)) return { error: 'Responda se está de acordo com a liderança.' }
  if (fd.get('declaration') !== 'on') return { error: 'Marque a declaração para enviar.' }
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
    reason_category: reasonCategory,
    reason_text: ((fd.get('reason_text') as string | null) ?? '').trim() || null,
    talked_to_leader: talked === 'sim',
    agrees_with_leadership: agrees,
    desired_last_day: (fd.get('desired_last_day') as string | null) || null,
    declaration_accepted: true,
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
  })
  if (error) return { error: 'Não foi possível iniciar agora. Tente de novo.' }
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
  const { data: interview } = await db.from('staff_exit_interviews').select('id, status, organization_id').eq('token', token).maybeSingle()
  if (!interview) return { error: 'Link inválido.' }
  if (interview.status === 'respondida') return { error: 'Essa entrevista já foi respondida. Obrigado!' }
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
