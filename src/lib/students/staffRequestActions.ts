'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { getSchoolLink } from '@/lib/auth/unit-access'
import { getStudentPersonIds } from '@/lib/school-scope'
import { getStaffRequestWindow, getLatestStaffRequest, destinationLabels, OPINION_LABELS, type LeaderOpinion } from './staffRequest'

export type StaffRequestActionState = { error?: string; ok?: boolean } | null

async function currentStudent(slug: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) return null
  const personIds = await getStudentPersonIds(db, org.id, user.id, user.email ?? null)
  return { user, orgId: org.id as string, personIds }
}

/** Aluno pede para servir como obreiro (card no Início). */
export async function solicitarEntradaObreiro(slug: string, _prev: StaffRequestActionState, formData: FormData): Promise<StaffRequestActionState> {
  const me = await currentStudent(slug)
  if (!me) return { error: 'Sessão expirada. Entre de novo.' }
  const db = createAdminClient()

  const win = await getStaffRequestWindow(me.orgId, me.personIds)
  if (!win?.open) return { error: 'O pedido para servir como obreiro ainda não está aberto para a sua turma.' }
  const latest = await getLatestStaffRequest(me.orgId, [win.personId])
  if (latest) return { error: 'Você já fez esse pedido.' }

  const motivation = String(formData.get('motivation') ?? '').trim()
  if (motivation.length < 10) return { error: 'Conte um pouco por que você quer servir (pelo menos uma frase).' }

  const destino = String(formData.get('destino') ?? '')
  let destinationMinistryId: string | null = null
  let destinationSchoolId: string | null = null
  if (destino.startsWith('m:')) {
    const { data } = await db.from('ministries').select('id').eq('id', destino.slice(2)).eq('organization_id', me.orgId).eq('active', true).maybeSingle()
    if (!data) return { error: 'Ministério inválido.' }
    destinationMinistryId = data.id
  } else if (destino.startsWith('s:')) {
    const { data } = await db.from('schools').select('id').eq('id', destino.slice(2)).eq('organization_id', me.orgId).maybeSingle()
    if (!data) return { error: 'Escola inválida.' }
    destinationSchoolId = data.id
  }

  const { data: req, error } = await db.from('student_staff_requests').insert({
    organization_id: me.orgId,
    person_id: win.personId,
    user_id: me.user.id,
    class_id: win.classId,
    school_id: win.schoolId,
    destination_ministry_id: destinationMinistryId,
    destination_school_id: destinationSchoolId,
    motivation,
  }).select('id').single()
  if (error || !req) return { error: 'Não foi possível enviar o pedido. Tente de novo.' }

  const { data: person } = await db.from('people').select('full_name').eq('id', win.personId).maybeSingle()
  const personName = (person as { full_name?: string } | null)?.full_name ?? 'Um aluno'

  // Push para os líderes da escola (fila do cron /api/push/process).
  await db.from('notification_events').insert({
    event_type: 'student_staff_request',
    payload: { organization_id: me.orgId, school_id: win.schoolId, record_id: req.id, person_name: personName },
  })

  // E-mail para os líderes da escola (o push só chega a quem tem o app).
  try {
    const { getRecipientUserIds } = await import('@/lib/notifications/recipients')
    const { sendNoticeEmail, emailsOfUsers } = await import('@/lib/email/sendNoticeEmail')
    const leaderIds = await getRecipientUserIds('student_staff_request', me.orgId, win.schoolId)
    const to = await emailsOfUsers(leaderIds)
    const label = (await destinationLabels([{ destination_ministry_id: destinationMinistryId, destination_school_id: destinationSchoolId }]))({ destination_ministry_id: destinationMinistryId, destination_school_id: destinationSchoolId })
    await sendNoticeEmail({
      organizationId: me.orgId,
      to,
      subject: `${personName} quer servir como obreiro`,
      title: 'Aluno quer servir como obreiro',
      paragraphs: [
        `${personName} (${win.schoolName} · ${win.className}) pediu para servir na base depois da escola.`,
        `Onde quer servir: ${label}.`,
        `Motivo: ${motivation}`,
        'Antes de seguir para o DH, o pedido precisa do seu parecer como líder da escola.',
      ],
      cta: { url: `https://www.sisgomission.com/${slug}/escolas/${win.schoolId}`, label: 'Dar o parecer' },
    })
  } catch { /* e-mail não bloqueia o pedido */ }

  revalidatePath(`/${slug}/dashboard`)
  return { ok: true }
}

/** Aluno desiste enquanto o líder ainda não deu o parecer. */
export async function cancelarPedidoObreiro(slug: string, _prev: StaffRequestActionState, formData: FormData): Promise<StaffRequestActionState> {
  const me = await currentStudent(slug)
  if (!me) return { error: 'Sessão expirada. Entre de novo.' }
  const id = String(formData.get('request_id') ?? '')
  const { data, error } = await createAdminClient().from('student_staff_requests')
    .update({ status: 'cancelado', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('organization_id', me.orgId)
    .in('person_id', me.personIds.length ? me.personIds : ['00000000-0000-0000-0000-000000000000'])
    .eq('status', 'aguardando_lider')
    .select('id')
  if (error || !data?.length) return { error: 'Não foi possível cancelar: o pedido já foi analisado pelo líder.' }
  revalidatePath(`/${slug}/dashboard`)
  return { ok: true }
}

/**
 * Parecer do líder da escola. O pedido vira uma pré-inscrição de obreiro
 * (staff_interest_forms) marcada com a origem — o trigger da migration 174
 * avisa a gestão e o ministério/escola de destino, e daí segue o fluxo
 * normal de inscrição de obreiro.
 */
export async function darParecerPedidoObreiro(slug: string, schoolId: string, _prev: StaffRequestActionState, formData: FormData): Promise<StaffRequestActionState> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Sessão expirada. Entre de novo.' }
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) return { error: 'Instituição não encontrada.' }
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const isLeader = isManagementRole(role)
    || (await getSchoolLink({ userId: user.id, orgId: org.id, role, preview }, schoolId)) === 'lider'
  if (!isLeader) return { error: 'Só o líder da escola pode dar o parecer.' }

  const id = String(formData.get('request_id') ?? '')
  const opinion = String(formData.get('opinion') ?? '') as LeaderOpinion
  if (!(opinion in OPINION_LABELS)) return { error: 'Escolha o seu parecer.' }
  const comment = String(formData.get('comment') ?? '').trim()
  if (opinion !== 'recomendo' && !comment) return { error: 'Conte o motivo no comentário — ele vai junto para o DH.' }

  const { data: req } = await db.from('student_staff_requests')
    .select('id, person_id, user_id, school_id, destination_ministry_id, destination_school_id, motivation, status')
    .eq('id', id).eq('organization_id', org.id).eq('school_id', schoolId).maybeSingle()
  if (!req || req.status !== 'aguardando_lider') return { error: 'Esse pedido já foi analisado.' }

  // Marca primeiro (só um líder fecha o pedido, mesmo com clique duplo).
  const now = new Date().toISOString()
  const { data: claimed } = await db.from('student_staff_requests')
    .update({ status: 'encaminhado', leader_opinion: opinion, leader_comment: comment || null, leader_id: user.id, leader_at: now, updated_at: now })
    .eq('id', id).eq('status', 'aguardando_lider')
    .select('id')
  if (!claimed?.length) return { error: 'Esse pedido já foi analisado.' }

  const [{ data: person }, { data: contacts }] = await Promise.all([
    db.from('people').select('full_name').eq('id', req.person_id).maybeSingle(),
    db.from('person_contacts').select('type, value, is_primary').eq('person_id', req.person_id),
  ])
  const pick = (type: string) => {
    const list = ((contacts ?? []) as Array<{ type: string; value: string; is_primary: boolean }>).filter(c => c.type === type)
    return (list.find(c => c.is_primary) ?? list[0])?.value ?? null
  }

  // Sem e-mail no cadastro: usa o do login do aluno (o DH precisa do contato).
  let email: string | null = pick('email')
  if (!email && req.user_id) {
    const { data: u } = await db.auth.admin.getUserById(req.user_id)
    email = u.user?.email ?? null
  }

  const { data: form, error } = await db.from('staff_interest_forms').insert({
    organization_id: org.id,
    person_id: req.person_id,
    full_name: (person as { full_name?: string } | null)?.full_name ?? '—',
    email,
    phone: pick('phone') ?? pick('whatsapp'),
    ministry_id: req.destination_ministry_id,
    school_id: req.destination_school_id,
    message: req.motivation,
    status: 'pendente',
    created_by: user.id,
    student_staff_request_id: req.id,
  }).select('id').single()

  if (error || !form) {
    // Desfaz a marcação: o líder pode tentar de novo.
    await db.from('student_staff_requests')
      .update({ status: 'aguardando_lider', leader_opinion: null, leader_comment: null, leader_id: null, leader_at: null })
      .eq('id', id)
    return { error: 'Não foi possível encaminhar o pedido. Tente de novo.' }
  }

  await db.from('student_staff_requests').update({ staff_interest_form_id: form.id }).eq('id', id)

  revalidatePath(`/${slug}/escolas/${schoolId}`)
  revalidatePath(`/${slug}/inscricoes`)
  return { ok: true }
}
