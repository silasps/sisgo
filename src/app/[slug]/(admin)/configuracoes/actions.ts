'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPaymentAccessRules } from '@/lib/auth/payment-access'
import { ACCENT_COLORS } from '@/lib/accent-colors'
import { revalidatePath } from 'next/cache'
import { asLooseClient } from '@/lib/supabase/loose-client'

async function verifyAccess(orgId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: memberships } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)

  type Membership = { organization_id: string; roles: unknown }
  const getRoleName = (m: Membership) => (m.roles as { name: string } | null)?.name
  const list = (memberships ?? []) as Membership[]
  const isSuperAdmin = list.some(m => getRoleName(m) === 'superadmin')
  const isLiderBase  = list.some(m =>
    getRoleName(m) === 'lider_base' && m.organization_id === orgId
  )

  if (!isSuperAdmin && !isLiderBase) return null
  return createAdminClient()
}

// E-mail de contato da base — usado também como contato da Política de
// Privacidade mostrada a aluno/obreiro nos formulários de inscrição (ver
// [slug]/privacidade). Só essa ação aceita admin_base além de líder/super —
// verifyAccess (acima) é reaproveitada por várias outras configs que ficam
// restritas a líder/superadmin, não dá pra alargar ali sem mexer em todas.
async function verifyOrgEmailAccess(orgId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: memberships } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)

  type Membership = { organization_id: string; roles: unknown }
  const getRoleName = (m: Membership) => (m.roles as { name: string } | null)?.name
  const list = (memberships ?? []) as Membership[]
  const isSuperAdmin = list.some(m => getRoleName(m) === 'superadmin')
  const canEdit = list.some(m =>
    (getRoleName(m) === 'lider_base' || getRoleName(m) === 'admin_base') && m.organization_id === orgId
  )

  if (!isSuperAdmin && !canEdit) return null
  return createAdminClient()
}

export async function updateOrgEmail(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyOrgEmailAccess(orgId)
  if (!admin) return
  const email = (formData.get('email') as string | null)?.trim() || null
  await admin.from('organizations').update({ email }).eq('id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
}

// Configurações de referências: DH também edita, é ele quem cuida delas.
async function canEditReferenceSettings(orgId: string): Promise<boolean> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { data: memberships } = await supabase.from('organization_users')
    .select('organization_id, roles(name)').eq('user_id', user.id).eq('active', true)
  const list = (memberships ?? []) as Array<{ organization_id: string | null; roles: unknown }>
  const roleOf = (m: { roles: unknown }) => (m.roles as { name: string } | null)?.name
  return list.some(m => roleOf(m) === 'superadmin')
    || list.some(m => m.organization_id === orgId && ['lider_base', 'admin_base', 'dh'].includes(roleOf(m) ?? ''))
}

// Exigir (ou não) recomendação de amigo na inscrição de obreiro.
export async function updateFriendReferenceRequired(orgId: string, slug: string, formData: FormData) {
  if (!(await canEditReferenceSettings(orgId))) return
  await createAdminClient().from('organizations')
    .update({ staff_friend_reference_required: formData.get('staff_friend_reference_required') === 'on' }).eq('id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
  revalidatePath(`/${slug}/inscricoes`)
}

// Contato que aparece para outras instituições do SISGO quando alguém que
// passou por aqui se inscreve lá (lib/people/crossOrgHistory.ts). DH também
// edita: é ele quem atende os pedidos de referência sobre pessoas.
export async function updateReferenceContact(orgId: string, slug: string, formData: FormData) {
  if (!(await canEditReferenceSettings(orgId))) return
  const val = (k: string) => ((formData.get(k) as string | null) ?? '').trim() || null
  await createAdminClient().from('organizations').update({
    reference_contact_name: val('reference_contact_name'),
    reference_contact_role: val('reference_contact_role'),
    reference_contact_phone: val('reference_contact_phone'),
    reference_contact_email: val('reference_contact_email'),
  }).eq('id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
}

export async function updateAccentColor(orgId: string, slug: string, colorKey: string) {
  if (!(colorKey in ACCENT_COLORS)) return
  const admin = await verifyAccess(orgId)
  if (!admin) return
  await admin.from('organizations').update({ accent_color: colorKey }).eq('id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
}

export async function updateLogoUrl(orgId: string, slug: string, logoUrl: string) {
  const admin = await verifyAccess(orgId)
  if (!admin) return
  await admin.from('organizations').update({ logo_url: logoUrl }).eq('id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
}

export async function updateIdCardEnabled(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  if (!admin) return
  await admin.from('organizations').update({ id_card_enabled: formData.get('id_card_enabled') === 'on' }).eq('id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
}

const ACCUMULABLE_PAIRS: [string, string][] = [
  ['dh', 'secretaria'], ['dh', 'hospitalidade'], ['dh', 'cozinha'],
  ['secretaria', 'hospitalidade'], ['secretaria', 'cozinha'],
  ['lider_eted', 'secretaria'], ['lider_eted', 'hospitalidade'], ['lider_eted', 'cozinha'],
  ['hospitalidade', 'cozinha'],
]

export async function updateRoleAccumulations(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  if (!admin) return

  const accumulations: Record<string, string[]> = {}
  for (const [source, target] of ACCUMULABLE_PAIRS) {
    if (formData.get(`acc_${source}_${target}`) === 'on') {
      if (!accumulations[source]) accumulations[source] = []
      accumulations[source].push(target)
    }
  }

  await admin.from('organizations').update({ role_accumulations: accumulations }).eq('id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
}

export async function addSchoolCreationDelegate(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  if (!admin) return
  const userId = formData.get('user_id') as string
  if (!userId) return

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const { error } = await admin.from('school_creation_delegates')
    .insert({ organization_id: orgId, user_id: userId, granted_by: user?.id ?? null })
  if (error) throw new Error(error.message)
  revalidatePath(`/${slug}/configuracoes`)
}

export async function removeSchoolCreationDelegate(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  if (!admin) return
  const delegateId = formData.get('delegate_id') as string
  if (!delegateId) return
  await admin.from('school_creation_delegates').delete().eq('id', delegateId).eq('organization_id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
}

// Quem cuida da plataforma de pagamento das inscrições (migration 207): papéis
// que entram e pessoas liberadas uma a uma. Só líder da base e superadmin.
export async function updatePaymentAccessRoles(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  if (!admin) return
  await savePaymentAccess(admin, orgId, slug, {
    allow_secretaria: formData.get('allow_secretaria') === 'on',
    allow_admin_base: formData.get('allow_admin_base') === 'on',
  })
}

export async function addPaymentAccessUser(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  const userId = String(formData.get('user_id') ?? '')
  if (!admin || !userId) return
  const { data: member } = await admin.from('organization_users').select('user_id')
    .eq('organization_id', orgId).eq('user_id', userId).eq('active', true).limit(1)
  if (!member?.length) return
  const { userIds } = await getPaymentAccessRules(admin, orgId)
  await savePaymentAccess(admin, orgId, slug, { user_ids: [...new Set([...userIds, userId])] })
}

export async function removePaymentAccessUser(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  const userId = String(formData.get('user_id') ?? '')
  if (!admin || !userId) return
  const { userIds } = await getPaymentAccessRules(admin, orgId)
  await savePaymentAccess(admin, orgId, slug, { user_ids: userIds.filter(id => id !== userId) })
}

async function savePaymentAccess(
  admin: ReturnType<typeof createAdminClient>, orgId: string, slug: string,
  patch: { allow_secretaria?: boolean; allow_admin_base?: boolean; user_ids?: string[] },
) {
  const { data: { user } } = await (await createClient()).auth.getUser()
  const { error } = await admin.from('payment_settings_access')
    .upsert({ organization_id: orgId, ...patch, updated_by: user?.id ?? null, updated_at: new Date().toISOString() })
  if (error) throw new Error(error.message)
  revalidatePath(`/${slug}/configuracoes`)
}

export async function updateAreaCashScopes(orgId: string, slug: string, formData: FormData) {
  const verifiedAdmin = await verifyAccess(orgId)
  if (!verifiedAdmin) return
  const admin = asLooseClient(verifiedAdmin)

  const { data: { user } } = await (await createClient()).auth.getUser()
  const enabled = new Set(formData.getAll('cash_scopes').map(String))

  const [{ data: schools }, { data: ministries }] = await Promise.all([
    admin.from('schools').select('id, name').eq('organization_id', orgId).eq('active', true),
    admin.from('ministries').select('id, name').eq('organization_id', orgId).eq('active', true),
  ])

  for (const school of (schools ?? []) as Array<{ id: string; name: string }>) {
    const isEnabled = enabled.has(`school:${school.id}`)
    const payload = {
      organization_id: orgId,
      entity_type: 'school',
      school_id: school.id,
      ministry_id: null,
      enabled: isEnabled,
      name_snapshot: school.name,
      configured_by: user?.id ?? null,
      configured_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    const { data: existingData } = await admin
      .from('finance_cash_scopes')
      .select('id')
      .eq('organization_id', orgId)
      .eq('entity_type', 'school')
      .eq('school_id', school.id)
      .maybeSingle()
    const existing = existingData as { id: string } | null | undefined

    if (existing?.id) {
      await admin.from('finance_cash_scopes').update(payload).eq('id', existing.id)
    } else {
      await admin.from('finance_cash_scopes').insert(payload)
    }
  }

  for (const ministry of (ministries ?? []) as Array<{ id: string; name: string }>) {
    const isEnabled = enabled.has(`ministry:${ministry.id}`)
    const payload = {
      organization_id: orgId,
      entity_type: 'ministry',
      school_id: null,
      ministry_id: ministry.id,
      enabled: isEnabled,
      name_snapshot: ministry.name,
      configured_by: user?.id ?? null,
      configured_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    const { data: existingData } = await admin
      .from('finance_cash_scopes')
      .select('id')
      .eq('organization_id', orgId)
      .eq('entity_type', 'ministry')
      .eq('ministry_id', ministry.id)
      .maybeSingle()
    const existing = existingData as { id: string } | null | undefined

    if (existing?.id) {
      await admin.from('finance_cash_scopes').update(payload).eq('id', existing.id)
    } else {
      await admin.from('finance_cash_scopes').insert(payload)
    }
  }

  revalidatePath(`/${slug}/configuracoes`)
  revalidatePath(`/${slug}/financeiro`)
  revalidatePath(`/${slug}/caixa`)
}

export async function updateStaffCommunicationLanguages(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  if (!admin) return
  const languages = formData.getAll('languages').map(String)
  await admin.from('organizations').update({ staff_communication_languages: languages }).eq('id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
}

export async function updateStudentCommunicationLanguages(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  if (!admin) return
  const languages = formData.getAll('languages').map(String)
  await admin.from('organizations').update({ student_communication_languages: languages }).eq('id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
}

// ── Chat institucional: política de quem pode iniciar com quem + bloqueios ──
export async function updateChatPolicy(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  if (!admin) return
  const { data: { user } } = await (await createClient()).auth.getUser()
  await admin.from('chat_policies').upsert({
    organization_id: orgId,
    aluno_pode_iniciar: formData.get('aluno_pode_iniciar') === 'on',
    aluno_escopo: (formData.get('aluno_escopo') as string) || 'qualquer_um',
    updated_at: new Date().toISOString(),
    updated_by: user?.id ?? null,
  }, { onConflict: 'organization_id' })
  revalidatePath(`/${slug}/configuracoes`)
}

export async function blockChatUser(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  if (!admin) return
  const { data: { user } } = await (await createClient()).auth.getUser()
  const blockedUserId = formData.get('user_id') as string
  const reason = (formData.get('reason') as string)?.trim() || null
  if (!blockedUserId || !user) return
  await admin.from('chat_blocks').insert({ organization_id: orgId, blocked_user_id: blockedUserId, reason, created_by: user.id })
  revalidatePath(`/${slug}/configuracoes`)
}

export async function unblockChatUser(orgId: string, slug: string, formData: FormData) {
  const admin = await verifyAccess(orgId)
  if (!admin) return
  const blockId = formData.get('block_id') as string
  if (!blockId) return
  await admin.from('chat_blocks').delete().eq('id', blockId).eq('organization_id', orgId)
  revalidatePath(`/${slug}/configuracoes`)
}
