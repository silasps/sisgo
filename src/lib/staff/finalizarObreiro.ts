import { notifyFinancePendency } from '@/lib/finance/notifyFinancePendency'
import { lookupPersonPhone, buildWelcomeWhatsappMessage } from '@/lib/staff/accountCredentials'
import { insertStageAdvance } from '@/lib/pipelineStageAdvance'
import { generateFirstAccessPassword } from '@/lib/import-pessoas/password'
import { loadObreiroPendencias } from '@/lib/staff/obreiroPendencias'
import type { CreatedAccess } from '@/app/[slug]/(admin)/pessoas/[personId]/acesso/actions'

// Aprovação final do obreiro (DH): cria/reativa o login, perfil de obreiro,
// vínculo com o ministério, histórico e e-mail de aprovação. Chamada pelas
// server actions de /inscricoes (card) e da tela da candidatura
// (formulario-obreiro/[id]) — mesma regra nas duas.
export async function finalizarObreiroCore(slug: string, formData: FormData): Promise<{ error: string } | CreatedAccess> {
  const { createAdminClient: adm } = await import('@/lib/supabase/admin')
  const { createClient } = await import('@/lib/supabase/server')
  const db = adm()
  const authClient = await createClient()
  const id = formData.get('id') as string
  const orgIdForm = formData.get('org_id') as string
  const personId = formData.get('person_id') as string
  const ministryId = (formData.get('ministry_id') as string | null) || null
  const email = (formData.get('email') as string).trim().toLowerCase()
  const now = new Date().toISOString()
  if (!id || !orgIdForm || !personId || !email) return { error: 'Dados obrigatórios faltando.' }

  const { data: { user: actingUser } } = await authClient.auth.getUser()
  const { data: orgUsers } = await authClient
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', actingUser?.id ?? '')
    .eq('active', true)

  const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const role = memberships.find(row => row.roles?.name === 'superadmin')?.roles?.name
    ?? memberships.find(row => row.organization_id === orgIdForm)?.roles?.name
    ?? ''
  if (!['superadmin', 'admin_base', 'lider_base', 'dh'].includes(role)) return { error: 'Sem permissão para finalizar.' }

  // Aprovar com pendência (antecedentes, pastor, hospitalidade…) é
  // permitido, mas cada uma exige justificativa — registrada abaixo, depois
  // da aprovação, no histórico de avanços manuais. Ver lib/staff/obreiroPendencias.
  const pendencias = await loadObreiroPendencias(db, id)
  const justificativas = new Map<string, string>()
  for (const p of pendencias) {
    const j = ((formData.get(`justificativa_${p.key}`) as string | null) ?? '').trim()
    if (!j) return { error: `Justifique a pendência antes de aprovar: ${p.title} (${p.detail}).` }
    justificativas.set(p.key, j)
  }

  const { data: skipRow } = await db.from('staff_applications')
    .select('pastor_reference_skip_reason, hospedagem_skip_reason, leader_word, leader_word_shared, interest_form_id, form_data, school_id').eq('id', id).maybeSingle()
  const schoolId = ministryId ? null : ((skipRow as { school_id?: string | null } | null)?.school_id ?? null)

  const { data: { users } } = await db.auth.admin.listUsers({ perPage: 1000 })
  const existingAuthUser = users.find(authUser => authUser.email?.toLowerCase() === email)
  let userId = existingAuthUser?.id
  // Senha automática (primeiro nome + 3 dígitos), trocada no primeiro login.
  // Quem já tinha login (ex.: ex-aluno) continua com a senha que já usa.
  const password = userId ? 'a mesma que já usa' : generateFirstAccessPassword((formData.get('name') as string | null) || 'obreiro')

  if (!userId) {
    const fullName = formData.get('name') as string
    const { data: created, error } = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, must_change_password: true },
    })
    if (error || !created.user) return { error: error?.message ?? 'Não foi possível criar o login.' }
    userId = created.user.id

    // Reaproveita a foto já enviada no formulário de inscrição (seção 10)
    // como avatar inicial — só faz sentido pra conta recém-criada, nunca
    // sobrescrevendo um avatar que a pessoa já tenha escolhido depois.
    const s10 = (skipRow as unknown as { form_data?: Record<string, unknown> } | null)?.form_data?.s10 as
      { doc_foto?: { path?: string } } | undefined
    const photoPath = s10?.doc_foto?.path
    if (photoPath) {
      const { copyApplicationPhotoToAvatar } = await import('@/lib/auth/copyApplicationPhotoToAvatar')
      const avatarUrl = await copyApplicationPhotoToAvatar('staff-application-documents', photoPath, userId)
      if (avatarUrl) {
        await db.auth.admin.updateUserById(userId, { user_metadata: { full_name: fullName, avatar_url: avatarUrl, must_change_password: true } })
      }
    }
  }

  let orgUserId = ''
  const { data: ministryRole } = await db.from('roles').select('id').eq('name', 'obreiro_ministerio').single()
  if (ministryRole) {
    const { data: existingOrgUser } = await db
      .from('organization_users')
      .select('id')
      .eq('organization_id', orgIdForm)
      .eq('user_id', userId)
      .maybeSingle()
    if (existingOrgUser) {
      await db.from('organization_users').update({ role_id: ministryRole.id, active: true, updated_at: now }).eq('id', existingOrgUser.id)
      orgUserId = existingOrgUser.id
    } else {
      const { data: newOrgUser } = await db.from('organization_users')
        .insert({ organization_id: orgIdForm, user_id: userId, role_id: ministryRole.id, active: true })
        .select('id').single()
      orgUserId = newOrgUser?.id ?? ''
    }
  }

  const { data: existingProfile } = await db.from('staff_profiles').select('id, active').eq('person_id', personId).maybeSingle()
  const profilePayload = {
    organization_id: orgIdForm,
    person_id: personId,
    role_title: 'Obreiro',
    area: ministryId || schoolId ? null : 'Base',
    active: true,
    // Readmissão: o perfil antigo volta a valer; a data de saída do período
    // anterior fica registrada em staff_terminations/person_status_history.
    left_at: null,
    user_id: userId,
    accepted_by: actingUser?.id ?? null,
    accepted_at: now,
  }
  if (existingProfile) {
    await db.from('staff_profiles').update(profilePayload).eq('id', existingProfile.id)
  } else {
    await db.from('staff_profiles').insert(profilePayload)
  }

  // Marca no histórico da pessoa (person_status_history) o início desse
  // período como obreiro — só quando não estava ativa antes, pra não gerar
  // linha duplicada num reenvio. É o que permite reconhecer, anos depois,
  // que alguém já foi obreiro (e desde quando) mesmo após ficar inativo.
  if (!existingProfile?.active) {
    await db.from('person_status_history').insert({
      person_id: personId,
      status: 'obreiro',
      started_at: now,
      created_by: actingUser?.id ?? null,
    })
  }

  if (schoolId) {
    await db.from('school_staff').upsert({
      school_id: schoolId,
      person_id: personId,
      role: 'Obreiro',
      active: true,
      joined_at: now,
    }, { onConflict: 'school_id,person_id' })
  }

  if (ministryId) {
    const { data: memberRole } = await db.from('ministry_roles').select('id').eq('ministry_id', ministryId).eq('name', 'Membro').maybeSingle()
    await db.from('ministry_members').upsert({
      ministry_id: ministryId,
      person_id: personId,
      ministry_role_id: memberRole?.id ?? null,
      active: true,
      joined_at: now,
    }, { onConflict: 'ministry_id,person_id' })
  }

  await db.from('staff_applications').update({
    status: 'aprovado',
    reviewed_at: now,
    reviewed_by: actingUser?.id ?? null,
    dh_finalized_at: now,
    dh_finalized_by: actingUser?.id ?? null,
  }).eq('id', id)

  for (const p of pendencias) {
    await insertStageAdvance(db, {
      organizationId: orgIdForm,
      applicationType: 'obreiro',
      applicationId: id,
      fromStage: 'Aprovado',
      toStage: p.stage,
      reason: `Aprovado com pendência (${p.detail}): ${justificativas.get(p.key)}`,
      userId: actingUser?.id ?? null,
    })
  }

  const notifyCandidate = formData.get('notify_candidate') === 'on'
  const notifyLeader = formData.get('notify_leader') === 'on'
  if (notifyCandidate || notifyLeader) {
    let leaderEmail: string | null = null
    if (notifyLeader && ministryId) {
      const { data: leaderRow } = await db.from('ministry_leaders').select('user_id').eq('ministry_id', ministryId).maybeSingle()
      if (leaderRow?.user_id) {
        const { data: leaderUser } = await db.auth.admin.getUserById(leaderRow.user_id)
        leaderEmail = leaderUser.user?.email ?? null
      }
    }
    await notifyFinancePendency({
      organizationId: orgIdForm,
      personId,
      personName: (formData.get('name') as string | null) || 'Pessoa',
      notifyCandidate,
      notifyLeaderEmail: leaderEmail,
    })
  }

  // E-mail de aprovação — best-effort, não bloqueia o redirect
  const { data: orgRow } = await db.from('organizations').select('name, email').eq('id', orgIdForm).maybeSingle()
  let ministryName: string | null = null
  if (ministryId) {
    const { data: ministryRow } = await db.from('ministries').select('name').eq('id', ministryId).maybeSingle()
    ministryName = ministryRow?.name ?? null
  }
  let candidateLanguage: string | null | undefined
  if (skipRow?.interest_form_id) {
    const { data: interestForm } = await db.from('staff_interest_forms')
      .select('language').eq('id', skipRow.interest_form_id).maybeSingle()
    candidateLanguage = interestForm?.language
  }
  const { sendStaffApprovalEmail } = await import('@/lib/email/sendStaffApprovalEmail')
  sendStaffApprovalEmail({
    to: email,
    candidateName: (formData.get('name') as string | null) || 'Obreiro',
    organizationName: orgRow?.name ?? 'Organização',
    ministryName,
    replyTo: orgRow?.email || 'noreply@sisgomission.com',
    organizationId: orgIdForm,
    language: candidateLanguage,
    leaderWord: skipRow?.leader_word_shared ? skipRow.leader_word : null,
  }).catch(() => {})

  const phone = await lookupPersonPhone(db, personId)
  const loginUrl = `https://www.sisgomission.com/${slug}`
  const whatsappMessage = buildWelcomeWhatsappMessage({
    fullName: (formData.get('name') as string) || 'Obreiro',
    orgName: orgRow?.name ?? 'sua base',
    loginUrl, email, password,
    existingAccount: !!existingAuthUser,
  })
  return { ok: true, email, password, phone, orgUserId, whatsappMessage }
}
