import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import {
  assignSchoolLeaderByPerson, addSchoolCoLeaderByPerson, removeSchoolLeader,
  removeSchoolStaff,
  approveSchoolObreiroRequest,
  rejectSchoolObreiroRequest, cancelSchoolObreiroRequest,
  deleteTurma,
} from '../actions'
import { DeleteTurmaButton } from '../DeleteTurmaButton'
import { SchoolConfigTabs } from './SchoolConfigTabs'
import { NovaTurmaModal } from './NovaTurmaModal'
import { InternationalPhoneField } from '@/components/ui/InternationalPhoneField'
import { TurmaActiveToggle } from './TurmaActiveToggle'
import { EmbedCodeBox } from '@/components/ui/EmbedCodeBox'
import { SearchableSelectModal } from '@/components/ui/SearchableSelectModal'
import { StaffRequestPersonField } from '@/components/staff/StaffRequestPersonField'
import { getServingUnitNames } from '@/lib/processes'

import { isManagementRole, isOperationalManager, canAssignLeadership } from '@/lib/auth/permissions'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { getSchoolLink } from '@/lib/auth/unit-access'
import { SCHOOL_TYPES } from '@/lib/schools'
import { triggerSiteRevalidation } from '@/lib/revalidate-webhook'
import { ensureSchoolSlug } from '@/lib/school/schoolSlug'
import { CheckCircle2, AlertTriangle, Settings, Image as ImageIcon } from 'lucide-react'
import { FileInputField } from '@/components/ui/FileInputField'
import { HoursField } from '@/components/ui/HoursField'
import { SubmitButton } from '@/components/ui/SubmitButton'

type Props = {
  params: Promise<{ slug: string; id: string }>
  searchParams: Promise<{ msg?: string; tab?: string; erro?: string }>
}

function whatsappDigits(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/\D/g, '')
  if (digits.length === 10 || digits.length === 11) return `55${digits}`
  if (digits.length >= 12 && digits.length <= 15) return digits
  return null
}

function WhatsAppButton({ phone }: { phone?: string | null }) {
  const digits = whatsappDigits(phone)
  if (!digits) {
    return (
      <span className="inline-flex cursor-not-allowed rounded-lg border border-gray-200 bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-400">
        WhatsApp
      </span>
    )
  }
  return (
    <a
      href={`https://wa.me/${digits}`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex rounded-lg border border-green-200 bg-green-50 px-3 py-1 text-xs font-semibold text-green-700 hover:bg-green-100"
    >
      WhatsApp
    </a>
  )
}

export default async function EditarEscolaPage({ params, searchParams }: Props) {
  const { slug, id } = await params
  const { msg, tab, erro } = await searchParams
  const initialTab = tab === 'turmas' ? 'turmas' as const : 'escola' as const
  const supabase = await createClient()
  const sbAdmin  = createAdminClient()

  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('organizations').select('id').eq('slug', slug).single(),
  ])
  if (!user || !org) notFound()

  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const isManagement    = isManagementRole(role)
  const canWrite        = isOperationalManager(role)
  const canAssignLeader = canAssignLeadership(role)

  // Escola, nomes de tipo já usados (sugestão no campo abaixo, pra não perder
  // o nome digitado numa escola anterior) e vínculo com a escola: juntos.
  // Uma das três visões abaixo (gestão / líder / obreiro): gestão prevalece;
  // fora dela, o vínculo com ESTA escola decide — ver lib/auth/unit-access.
  const [{ data: escola }, { data: typeNameRows }, link] = await Promise.all([
    supabase.from('schools').select('*').eq('id', id).eq('organization_id', org.id).single(),
    supabase.from('schools').select('type_name').eq('organization_id', org.id),
    isManagement ? Promise.resolve(null) : getSchoolLink({ userId: user.id, orgId: org.id, role, preview }, id),
  ])
  if (!escola) notFound()
  const existingTypeNames = [...new Set((typeNameRows ?? []).map(r => r.type_name).filter(Boolean))].sort()
  const todayStr = new Date().toISOString().slice(0, 10)

  if (!isManagement && !link) redirect(`/${slug}/escolas`)
  const isLiderEted   = link === 'lider'
  const isObreiroEted = link === 'obreiro'

  // Daqui em diante só se depende da escola/vínculo: tudo junto.
  const [
    { data: turmas },
    { data: staffData },
    { data: allPeople },
    servingUnitNames,
    { data: pendingReqData },
    { data: myReqData },
    { data: leaderRows },
  ] = await Promise.all([
    supabase
      .from('school_classes')
      .select('id, name, year, semester, starts_at, active')
      .eq('school_id', id)
      .order('starts_at', { ascending: false }),
    supabase
      .from('school_staff').select('id, person_id, role, people(full_name)')
      .eq('school_id', id).eq('active', true).order('joined_at', { ascending: true }),
    supabase
      .from('people').select('id, full_name').eq('organization_id', org.id).order('full_name'),
    // Pro "Solicitar adição" do líder e o "Adicionar diretamente" do DH: avisa
    // quem já serve em outro lugar (aí vira pedido pro líder de lá).
    (isLiderEted || canWrite) ? getServingUnitNames(org.id, { type: 'school', id }) : Promise.resolve(new Map<string, string>()),
    // Solicitações pendentes (DH/admin vê para aprovar — lider_base só visualiza)
    canWrite
      ? supabase
        .from('school_pending_requests')
        .select('id, role, notes, status, requested_by, person_id, created_at, review_notes, people(full_name)')
        .eq('school_id', id).eq('status', 'pendente').order('created_at', { ascending: true })
      : Promise.resolve({ data: [] }),
    // Minhas solicitações (líder vê status + motivo de recusa)
    isLiderEted
      ? supabase
        .from('school_pending_requests')
        .select('id, role, notes, status, requested_by, person_id, created_at, review_notes, people(full_name)')
        .eq('school_id', id).eq('requested_by', user.id)
        .not('status', 'in', '("cancelado")').order('created_at', { ascending: false }).limit(10)
      : Promise.resolve({ data: [] }),
    supabase
      .from('school_leaders')
      .select('user_id')
      .eq('school_id', id),
  ])

  // Motivo que impede excluir cada turma (aluno, inscrição enviada ou
  // pré-inscrição) e quantos rascunhos ela tem — vão pro modal da lixeira.
  const { turmaDeleteBlockReason } = await import('@/lib/school/turmaDelete')
  const { createAdminClient: mkAdminForDelete } = await import('@/lib/supabase/admin')
  const sbDelete = mkAdminForDelete()
  const turmaDeleteInfo = new Map(await Promise.all((turmas ?? []).map(async t => {
    const [blockReason, { count: drafts }] = await Promise.all([
      turmaDeleteBlockReason(sbDelete, t.id),
      sbDelete.from('school_applications').select('id', { count: 'exact', head: true }).eq('class_id', t.id).eq('status', 'rascunho'),
    ])
    return [t.id, { blockReason, drafts: drafts ?? 0 }] as const
  })))

  // ── Obreiros da escola ───────────────────────────────────────────────────────
  type StaffRow = { id: string; person_id: string; role: string; people: { full_name: string } | null }
  type ObreiroReqRow = {
    id: string; role: string; notes: string | null; status: string
    requested_by: string; person_id: string | null; created_at: string; review_notes: string | null
    people: { full_name: string } | null
  }

  const staffMembers = (staffData ?? []) as unknown as StaffRow[]
  const staffPersonIds = new Set(staffMembers.map(s => s.person_id))

  const availablePeople = (allPeople ?? []).filter(p => !staffPersonIds.has(p.id))
  const pendingObreiroRequests = (pendingReqData ?? []) as unknown as ObreiroReqRow[]
  const myObreiroRequests = (myReqData ?? []) as unknown as ObreiroReqRow[]

  const requestUserIds = [...new Set(pendingObreiroRequests.map(req => req.requested_by).filter(Boolean))]
  const requestPhoneByUser = new Map<string, string | null>()
  if (requestUserIds.length > 0) {
    const { data: profiles } = await sbAdmin
      .from('staff_profiles')
      .select('user_id, person_id')
      .eq('organization_id', org.id)
      .in('user_id', requestUserIds)
    const personByUser = new Map<string, string>()
    for (const profile of (profiles ?? []) as Array<{ user_id: string | null; person_id: string }>) {
      if (profile.user_id) personByUser.set(profile.user_id, profile.person_id)
    }
    const personIds = [...new Set([...personByUser.values()])]
    if (personIds.length > 0) {
      const { data: contacts } = await sbAdmin
        .from('person_contacts')
        .select('person_id, type, value, is_primary')
        .in('person_id', personIds)
        .in('type', ['whatsapp', 'phone'])
      const contactsByPerson = new Map<string, Array<{ type: string; value: string; is_primary: boolean }>>()
      for (const contact of (contacts ?? []) as Array<{ person_id: string; type: string; value: string; is_primary: boolean }>) {
        const list = contactsByPerson.get(contact.person_id) ?? []
        list.push(contact)
        contactsByPerson.set(contact.person_id, list)
      }
      for (const [userId, personId] of personByUser.entries()) {
        const personContacts = contactsByPerson.get(personId) ?? []
        const chosen = personContacts.find(c => c.type === 'whatsapp' && c.is_primary)
          ?? personContacts.find(c => c.type === 'whatsapp')
          ?? personContacts.find(c => c.type === 'phone' && c.is_primary)
          ?? personContacts.find(c => c.type === 'phone')
        requestPhoneByUser.set(userId, chosen?.value ?? null)
      }
    }
  }

  // ── Dados de liderança (management) — uma escola pode ter vários líderes
  // (colíderes): school_leaders só tem unique(school_id, user_id), não um
  // líder único por escola. ─────────────────────────────────────────────────
  let leaders: Array<{ userId: string; email: string | null }> = []
  // Busca entre TODAS as pessoas da base, não só quem já tem login — quem
  // ainda não tem login ganha um na hora de virar líder (ver
  // resolvePersonToUserId em ../actions). Sem isso, promover alguém a líder
  // exigia dar login manualmente antes, num fluxo separado.
  let peopleForAssignment: Array<{ id: string; label: string }> = []

  if (isManagement) {
    const leaderUserIds = (leaderRows ?? []).map(r => r.user_id)
    if (leaderUserIds.length > 0) {
      leaders = await Promise.all(leaderUserIds.map(async userId => {
        const { data: { user: lu } } = await sbAdmin.auth.admin.getUserById(userId)
        return { userId, email: lu?.email ?? null }
      }))
    }
    if (canAssignLeader) {
      const [{ data: peopleData }, { data: staffRows }] = await Promise.all([
        supabase.from('people').select('id, full_name').eq('organization_id', org.id).order('full_name'),
        sbAdmin.from('staff_profiles').select('person_id, user_id').eq('organization_id', org.id).not('user_id', 'is', null),
      ])
      const leaderUserIdSet = new Set(leaderUserIds)
      const userIdByPersonId = new Map((staffRows ?? []).map(s => [s.person_id, s.user_id as string]))
      peopleForAssignment = (peopleData ?? [])
        .filter(p => {
          const uid = userIdByPersonId.get(p.id)
          return !uid || !leaderUserIdSet.has(uid)
        })
        .map(p => ({ id: p.id, label: p.full_name }))
    }
  }

  // ── Server actions ───────────────────────────────────────────────────────────

  async function updateSchool(formData: FormData) {
    'use server'
    const { createAdminClient: mkAdmin } = await import('@/lib/supabase/admin')
    const sb = mkAdmin()
    const objectives    = (formData.get('objectives') as string ?? '').split('\n').map(s => s.trim()).filter(Boolean)
    const prerequisites = (formData.get('prerequisites') as string ?? '').split('\n').map(s => s.trim()).filter(Boolean)

    // Imagem hero: upload no bucket público school-media (já existe desde a
    // migration 003, sem migration nova aqui). undefined = não mexe no que
    // já tem; null = removeu; string = trocou.
    const heroFile = formData.get('hero_image') as File | null
    const removeHero = formData.get('remove_hero_image') === '1'
    let heroImageUrl: string | null | undefined
    const extractSchoolMediaPath = (url: string | null) => {
      const marker = '/school-media/'
      const idx = url ? url.indexOf(marker) : -1
      return idx === -1 ? null : url!.slice(idx + marker.length)
    }
    if (heroFile && heroFile.size > 0) {
      const ext = heroFile.type === 'image/png' ? 'png' : heroFile.type === 'image/webp' ? 'webp' : 'jpg'
      const path = `${id}/hero-${Date.now()}.${ext}`
      const buffer = Buffer.from(await heroFile.arrayBuffer())
      const { error: uploadError } = await sb.storage.from('school-media').upload(path, buffer, { contentType: heroFile.type })
      if (!uploadError) {
        heroImageUrl = sb.storage.from('school-media').getPublicUrl(path).data.publicUrl
        const oldPath = extractSchoolMediaPath(escola.hero_image_url as string | null)
        if (oldPath) await sb.storage.from('school-media').remove([oldPath])
      }
    } else if (removeHero) {
      const oldPath = extractSchoolMediaPath(escola.hero_image_url as string | null)
      if (oldPath) await sb.storage.from('school-media').remove([oldPath])
      heroImageUrl = null
    }

    const newName = formData.get('name') as string

    await sb.from('schools').update({
      name: newName,
      acronym: (formData.get('acronym') as string) || null,
      school_type: formData.get('school_type') as string,
      type_name: (formData.get('type_name') as string)?.trim() || 'Escola',
      subtitle: (formData.get('subtitle') as string) || null,
      long_description: (formData.get('long_description') as string) || null,
      target_audience: (formData.get('target_audience') as string) || null,
      duration_description: (formData.get('duration_description') as string) || null,
      duration_hours: formData.get('duration_hours') ? Number(formData.get('duration_hours')) : null,
      ...(heroImageUrl !== undefined ? { hero_image_url: heroImageUrl } : {}),
      promo_video_url: (formData.get('promo_video_url') as string) || null,
      objectives: objectives.length ? objectives : null,
      prerequisites: prerequisites.length ? prerequisites : null,
      is_public: formData.get('is_public') === 'on',
      public_form_mode: (formData.get('public_form_mode') as string) || 'completa',
      active: formData.get('active') === 'on',
    }).eq('id', id)

    // Endereço público (slug) não é mais editável — gera na hora se ainda
    // não existir (escola criada antes dessa mudança, ou nome definido
    // depois), a partir do nome que acabou de ser salvo.
    await ensureSchoolSlug({
      schoolId: id, organizationId: org!.id, orgPathSlug: slug,
      name: newName, currentSlug: (escola as unknown as { slug: string | null }).slug,
    })

    await triggerSiteRevalidation(org!.id, 'schools')
    redirect(`/${slug}/escolas/${id}?msg=atualizado`)
  }

  async function updateEmail(formData: FormData) {
    'use server'
    const { createAdminClient: mkAdmin } = await import('@/lib/supabase/admin')
    const { headers: hdrs } = await import('next/headers')
    const sb = mkAdmin()
    const newEmail = (formData.get('contact_email') as string)?.trim().toLowerCase() || null
    const { data: current } = await sb.from('schools').select('contact_email, name').eq('id', id).single()
    if (newEmail === (current?.contact_email ?? null)) redirect(`/${slug}/escolas/${id}`)
    if (!newEmail) {
      await sb.from('schools').update({ contact_email: null, contact_email_verified: false, contact_email_token: null, contact_email_token_expires_at: null }).eq('id', id)
      redirect(`/${slug}/escolas/${id}`)
    }
    const token = crypto.randomUUID()
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()
    await sb.from('schools').update({ contact_email: newEmail, contact_email_verified: false, contact_email_token: token, contact_email_token_expires_at: expiresAt }).eq('id', id)
    const headersList = await hdrs()
    const host = headersList.get('host') ?? 'localhost:3000'
    const protocol = host.startsWith('localhost') ? 'http' : 'https'
    const verifyUrl = `${protocol}://${host}/${slug}/verificar-email/${token}`
    const { sendVerificationEmail } = await import('@/lib/email/sendVerificationEmail')
    await sendVerificationEmail({ to: newEmail, schoolName: current?.name ?? 'escola', verifyUrl })
    redirect(`/${slug}/escolas/${id}`)
  }

  // Telefone/WhatsApp de contato (opcional): aparece junto do e-mail onde o
  // formulário de inscrição manda falar com a organização.
  async function updatePhone(formData: FormData) {
    'use server'
    const { createAdminClient: mkAdmin } = await import('@/lib/supabase/admin')
    const { createClient: mkServer } = await import('@/lib/supabase/server')
    const { getCurrentOrganizationRole: getRole } = await import('@/lib/auth/org-role')
    const { isManagementRole: isMgmt } = await import('@/lib/auth/permissions')
    const { getSchoolLink: getLink } = await import('@/lib/auth/unit-access')
    const authClient = await mkServer()
    const { data: { user: actionUser } } = await authClient.auth.getUser()
    const orgId = org?.id
    if (!actionUser || !orgId) return
    const { role: r, preview: p } = await getRole(authClient, actionUser.id, orgId)
    if (!isMgmt(r) && (await getLink({ userId: actionUser.id, orgId, role: r, preview: p }, id)) !== 'lider') return
    const raw = ((formData.get('contact_phone') as string) ?? '').trim().slice(0, 40)
    await mkAdmin().from('schools').update({ contact_phone: raw || null }).eq('id', id).eq('organization_id', orgId)
    redirect(`/${slug}/escolas/${id}/configuracoes?msg=atualizado`)
  }

  async function reenviarVerificacao() {
    'use server'
    const { createAdminClient: mkAdmin } = await import('@/lib/supabase/admin')
    const { headers: hdrs } = await import('next/headers')
    const sb = mkAdmin()
    const { data: current } = await sb.from('schools').select('contact_email, name').eq('id', id).single()
    if (!current?.contact_email) return
    const token = crypto.randomUUID()
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()
    await sb.from('schools').update({ contact_email_verified: false, contact_email_token: token, contact_email_token_expires_at: expiresAt }).eq('id', id)
    const headersList = await hdrs()
    const host = headersList.get('host') ?? 'localhost:3000'
    const protocol = host.startsWith('localhost') ? 'http' : 'https'
    const verifyUrl = `${protocol}://${host}/${slug}/verificar-email/${token}`
    const { sendVerificationEmail } = await import('@/lib/email/sendVerificationEmail')
    await sendVerificationEmail({ to: current.contact_email, schoolName: current.name, verifyUrl })
    redirect(`/${slug}/escolas/${id}`)
  }

  async function createTurma(formData: FormData) {
    'use server'
    const { createAdminClient: mkAdmin } = await import('@/lib/supabase/admin')
    const sb = mkAdmin()

    // A turma já nasce com o default atual da escola (não o modelo
    // original, caso a escola já tenha se desviado dele) — fica como
    // pendência pra alguém revisar/confirmar em Configurar formulário
    // (ver form_config_confirmed e o banner em turmas/[classId]/page.tsx).
    const { data: schoolRow } = await sb.from('schools').select('form_config').eq('id', id).single()
    const schoolHiddenFields = (schoolRow?.form_config as { hidden_fields?: string[] } | null)?.hidden_fields ?? []

    const { data: newClass, error } = await sb.from('school_classes').insert({
      school_id: id,
      name: formData.get('name') as string,
      year: formData.get('year') ? Number(formData.get('year')) : null,
      semester: formData.get('semester') ? Number(formData.get('semester')) : null,
      starts_at: (formData.get('starts_at') as string) || null,
      ends_at: (formData.get('ends_at') as string) || null,
      max_students: formData.get('max_students') ? Number(formData.get('max_students')) : null,
      active: true,
      form_config: { hidden_fields: schoolHiddenFields },
      form_config_confirmed: false,
    }).select('id').single()
    if (error || !newClass) redirect(`/${slug}/escolas/${id}`)
    await triggerSiteRevalidation(org!.id, 'events')
    redirect(`/${slug}/escolas/${id}/turmas/${newClass.id}`)
  }

  const handleAssignLeader = async (formData: FormData) => {
    'use server'
    const personId = formData.get('person_id') as string
    if (!personId) return
    const result = await assignSchoolLeaderByPerson(org.id, id, personId)
    if (result.error) redirect(`/${slug}/escolas/${id}/configuracoes?erro=${encodeURIComponent(result.error)}`)
    redirect(`/${slug}/escolas/${id}/configuracoes?msg=lider_atribuido`)
  }

  const handleAddCoLeader = async (formData: FormData) => {
    'use server'
    const personId = formData.get('person_id') as string
    if (!personId) return
    const result = await addSchoolCoLeaderByPerson(org.id, id, personId)
    if (result.error) redirect(`/${slug}/escolas/${id}/configuracoes?erro=${encodeURIComponent(result.error)}`)
    redirect(`/${slug}/escolas/${id}/configuracoes?msg=lider_atribuido`)
  }

  const handleRemoveLeader = async (formData: FormData) => {
    'use server'
    const userId = formData.get('user_id') as string
    if (!userId) return
    await removeSchoolLeader(id, userId, org.id)
    redirect(`/${slug}/escolas/${id}/configuracoes`)
  }

  const handleAddStaff = async (formData: FormData) => {
    'use server'
    const personId = formData.get('person_id') as string
    if (!personId) return
    // Tipo e período só vêm quando a pessoa já serve em outro lugar (ver StaffRequestPersonField).
    const startsOn = (formData.get('starts_on') as string) || new Date().toISOString().slice(0, 10)
    const endsOn = (formData.get('ends_on') as string) || null
    if (endsOn && endsOn < startsOn) {
      redirect(`/${slug}/escolas/${id}/configuracoes?erro=${encodeURIComponent('A data final do acúmulo é antes da data de início.')}`)
    }
    const { addSchoolStaffChecked } = await import('../actions')
    const result = await addSchoolStaffChecked({
      orgId: org.id, schoolId: id, personId, role: (formData.get('role') as string).trim() || 'Obreiro',
      requestedBy: user.id, moveType: formData.get('move_type') === 'transferencia' ? 'transferencia' : 'acumulo',
      startsOn, endsOn,
    })
    redirect(result === 'pending_loan' ? `/${slug}/escolas/${id}?pending=1` : `/${slug}/escolas/${id}`)
  }

  const handleRemoveStaff = async (formData: FormData) => {
    'use server'
    await removeSchoolStaff(formData.get('staff_id') as string)
    redirect(`/${slug}/escolas/${id}`)
  }

  // Mesmo fluxo do "Solicitar adição" da aba Equipe (ver requestStaffForUnit):
  // quem já serve em outro lugar vira pedido pro líder de lá. O retorno vai
  // pra Equipe, que mostra a mensagem e os pedidos em andamento.
  const handleRequestObreiro = async (formData: FormData) => {
    'use server'
    const personId = formData.get('person_id') as string
    if (!personId) return
    const { requestStaffForUnit } = await import('@/lib/staff-loans')
    const result = await requestStaffForUnit({
      orgId: org.id, to: { type: 'school', id }, personId, requestedBy: user.id,
      role: (formData.get('role') as string)?.trim() || 'Obreiro', ministryRoleId: null,
      notes: (formData.get('notes') as string)?.trim() || null,
      moveType: formData.get('move_type') === 'transferencia' ? 'transferencia' : 'acumulo',
      startsOn: (formData.get('starts_on') as string) || null,
      endsOn: (formData.get('ends_on') as string) || null,
    })
    if (result === 'invalid_period') {
      redirect(`/${slug}/escolas/${id}/equipe?erro=${encodeURIComponent('A data final do acúmulo é antes da data de início.')}`)
    }
    redirect(`/${slug}/escolas/${id}/equipe?msg=${result === 'pending_loan' ? 'pedido_lider' : 'enviada'}`)
  }

  const handleApproveObreiro = async (formData: FormData) => {
    'use server'
    await approveSchoolObreiroRequest(formData.get('request_id') as string, user.id)
    redirect(`/${slug}/escolas/${id}`)
  }

  const handleRejectObreiro = async (formData: FormData) => {
    'use server'
    await rejectSchoolObreiroRequest(
      formData.get('request_id') as string, user.id,
      (formData.get('review_notes') as string) || null,
    )
    redirect(`/${slug}/escolas/${id}`)
  }

  const handleCancelObreiro = async (formData: FormData) => {
    'use server'
    await cancelSchoolObreiroRequest(formData.get('request_id') as string)
    redirect(`/${slug}/escolas/${id}`)
  }

  const handleDeleteTurma = async (formData: FormData) => {
    'use server'
    const result = await deleteTurma(formData.get('class_id') as string, (formData.get('confirm_name') as string) ?? '')
    if (result.error) redirect(`/${slug}/escolas/${id}/configuracoes?tab=turmas&erro=${encodeURIComponent(result.error)}`)
    await triggerSiteRevalidation(org.id, 'events')
    redirect(`/${slug}/escolas/${id}/configuracoes?tab=turmas`)
  }

  const publicUrl = (escola as unknown as { slug: string | null }).slug
    ? `/${slug}/escola/${(escola as unknown as { slug: string | null }).slug}`
    : null

  const msgs: Record<string, { text: string; cls: string }> = {
    atualizado:          { text: 'Escola atualizada.', cls: 'bg-green-50 border-green-200 text-green-700' },
    lider_atribuido:     { text: 'Líder atribuído com sucesso.', cls: 'bg-green-50 border-green-200 text-green-700' },
    solicitacao_enviada: { text: 'Solicitação enviada ao DH.', cls: 'bg-blue-50 border-blue-200 text-blue-700' },
  }

  return (
    <>
      {/* ════════ VISÃO MANAGEMENT ═══════════════════════════════════════════════ */}
      {isManagement && (
        <main className="p-4 md:p-6 overflow-y-auto flex-1">
          {msg && msgs[msg] && (
            <div className={`border rounded-lg px-4 py-3 text-sm mb-4 ${msgs[msg].cls}`}>
              {msgs[msg].text}
            </div>
          )}
          {erro && (
            <div className="border rounded-lg px-4 py-3 text-sm mb-4 bg-red-50 border-red-200 text-red-700">
              {erro}
            </div>
          )}

          <SchoolConfigTabs
            turmasCount={turmas?.length ?? 0}
            initialTab={initialTab}
            turmas={
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-semibold text-gray-900">Turmas</h2>
                  <NovaTurmaModal action={createTurma} />
                </div>
                {turmas && turmas.length > 0 ? (
                  <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
                    {turmas.map(t => {
                      const deleteInfo = turmaDeleteInfo.get(t.id)
                      return (
                        <div key={t.id} className="group relative flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-brand-50 transition-colors">
                          <Link href={`/${slug}/escolas/${id}/turmas/${t.id}`} className="absolute inset-0" aria-label={`Abrir turma ${t.name}`} />
                          <div className="pointer-events-none min-w-0 flex-1">
                            <p className="font-medium text-sm text-gray-900 group-hover:text-brand-700 transition-colors truncate">{t.name}</p>
                            <p className="text-xs text-gray-400">
                              {[t.year, t.semester ? `${t.semester}º sem.` : null].filter(Boolean).join(' · ')}
                              {t.starts_at ? ` · Início: ${new Date(t.starts_at).toLocaleDateString('pt-BR')}` : ''}
                            </p>
                          </div>
                          <div className="relative z-10 pointer-events-auto flex items-center gap-1 ml-3 flex-shrink-0">
                            {/* Olhinho — toggle ativo/inativo */}
                            <TurmaActiveToggle classId={t.id} active={t.active} organizationId={org.id} />
                            {/* Lápis — editar */}
                            <Link
                              href={`/${slug}/escolas/${id}/turmas/${t.id}`}
                              title="Editar turma"
                              className="p-1.5 rounded-lg text-gray-400 hover:text-brand-600 hover:bg-brand-50 transition-colors"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                            </Link>
                            {/* Lixeira — excluir (só sem alunos/inscrições, digitando o nome) */}
                            <DeleteTurmaButton
                              classId={t.id}
                              className={t.name}
                              blockReason={deleteInfo?.blockReason ?? null}
                              draftCount={deleteInfo?.drafts ?? 0}
                              action={handleDeleteTurma}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-gray-400">Nenhuma turma cadastrada ainda.</p>
                )}
              </div>
            }
            escola={
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 animate-stagger">

            {/* Coluna principal */}
            <div className="lg:col-span-2 space-y-6">

              {/* Formulário da escola */}
              <form action={updateSchool} className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
                <div className="p-5">
                  <h2 className="font-semibold text-gray-900 mb-4">Informações gerais</h2>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <Field label="Nome da escola *" name="name" defaultValue={escola.name} required />
                    </div>
                    <Field label="Sigla / Acrônimo" name="acronym" defaultValue={escola.acronym ?? ''} placeholder="Ex: ETED" />
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Endereço público (automático)</label>
                      <p className="text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 truncate">
                        {(escola as unknown as { slug: string | null }).slug || 'gerado ao salvar, a partir do nome'}
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Categoria</label>
                      <select name="school_type" defaultValue={(escola as unknown as { school_type: string }).school_type}
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400">
                        {SCHOOL_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                      <p className="text-[11px] text-gray-400 mt-1">Define o formato do formulário de inscrição.</p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Nome do tipo *</label>
                      <input name="type_name" required list="type-name-suggestions"
                        defaultValue={(escola as unknown as { type_name: string | null }).type_name ?? ''}
                        placeholder="Ex: ETED, Curso Técnico..."
                        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                      <datalist id="type-name-suggestions">
                        {existingTypeNames.map(name => <option key={name} value={name!} />)}
                      </datalist>
                    </div>
                    <div className="sm:col-span-2">
                      <Field label="Subtítulo" name="subtitle" defaultValue={(escola as unknown as { subtitle: string | null }).subtitle ?? ''} placeholder="Uma frase que resume o propósito da escola" />
                    </div>
                    <Field label="Duração (texto, pra página pública)" name="duration_description" defaultValue={(escola as unknown as { duration_description: string | null }).duration_description ?? ''} placeholder="Ex: 20 semanas (5 meses)" />
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Carga horária total (horas)</label>
                      <HoursField name="duration_hours" defaultValue={(escola as unknown as { duration_hours: number | null }).duration_hours} />
                    </div>
                    <Field label="URL do vídeo promocional" name="promo_video_url" defaultValue={(escola as unknown as { promo_video_url: string | null }).promo_video_url ?? ''} placeholder="https://youtube.com/..." />
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-gray-500 mb-1">Imagem hero</label>
                      <FileInputField
                        name="hero_image"
                        accept="image/jpeg,image/png,image/webp"
                        tone="indigo"
                        icon={<ImageIcon size={16} aria-hidden />}
                        title="Imagem de capa da página pública"
                        badgeLabel="Opcional" readyLabel="Pronta"
                        dropLabel="Clique ou arraste uma imagem" dropHint="JPG, PNG ou WEBP"
                        attachedLabel="Imagem anexada"
                        changeLabel="Trocar" removeLabel="Remover"
                        crop={{
                          aspect: 16 / 9, title: 'Ajustar imagem hero', zoomLabel: 'Zoom',
                          confirmLabel: 'Confirmar', cancelLabel: 'Cancelar',
                          errorLabel: 'Não foi possível recortar a imagem.', editLabel: 'Ajustar recorte',
                        }}
                        existingFileUrl={(escola as unknown as { hero_image_url: string | null }).hero_image_url}
                        existingFileType={(escola as unknown as { hero_image_url: string | null }).hero_image_url ? 'image/jpeg' : null}
                      />
                      <p className="text-[11px] text-gray-400 mt-1">
                        Recomendado: 1600×900px (proporção 16:9), até 10MB. Se for criar no Canva, use o formato &ldquo;Apresentação (16:9)&rdquo; ou um tamanho customizado de 1600×900.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-5">
                  <h2 className="font-semibold text-gray-900 mb-4">Conteúdo público</h2>
                  <div className="space-y-4">
                    <TextArea label="Descrição completa" name="long_description"
                      defaultValue={(escola as unknown as { long_description: string | null }).long_description ?? ''}
                      placeholder="O que é esta escola? Qual o objetivo do programa?" rows={5} />
                    <TextArea label="Público-alvo" name="target_audience"
                      defaultValue={(escola as unknown as { target_audience: string | null }).target_audience ?? ''}
                      placeholder="Para quem é indicada esta escola?" rows={3} />
                    <TextArea label="Objetivos (1 por linha)" name="objectives"
                      defaultValue={((escola as unknown as { objectives: string[] | null }).objectives ?? []).join('\n')}
                      placeholder={'Crescer no relacionamento com Deus\nSer desafiado para as missões'} rows={4} />
                    <TextArea label="Pré-requisitos (1 por linha)" name="prerequisites"
                      defaultValue={((escola as unknown as { prerequisites: string[] | null }).prerequisites ?? []).join('\n')}
                      placeholder={'Cristão com 2+ anos de fé\nEnvolvido em uma igreja'} rows={4} />
                  </div>
                </div>

                <div id="visibilidade" className="p-5">
                  <h2 className="font-semibold text-gray-900 mb-4">Visibilidade</h2>
                  <div className="flex flex-col gap-3">
                    <Toggle name="is_public" label="Página pública ativa"
                      description="Aparece na listagem pública da base e a URL da escola fica acessível"
                      defaultChecked={(escola as unknown as { is_public: boolean }).is_public} />
                    <Toggle name="active" label="Escola ativa"
                      description="Escola aparece no sistema de gestão"
                      defaultChecked={escola.active ?? true} />
                  </div>
                  <div className="mt-4 pt-4 border-t border-gray-100">
                    <label className="block text-xs font-medium text-gray-500 mb-1">Página pública</label>
                    <select name="public_form_mode"
                      defaultValue={(escola as unknown as { public_form_mode: string | null }).public_form_mode ?? 'completa'}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400">
                      <option value="completa">Página completa (descrição, estrutura, turma...)</option>
                      <option value="somente_formulario">Somente formulário — pula direto pra inscrição</option>
                    </select>
                    <p className="text-[11px] text-gray-400 mt-1">
                      &ldquo;Somente formulário&rdquo; é ideal pra eventos — a pessoa cai direto na coleta de
                      dados, sem página descrevendo o evento.
                    </p>
                  </div>
                </div>

                <div className="p-5 flex justify-end gap-3">
                  <Link href={`/${slug}/escolas`} className="px-5 py-2 text-sm text-gray-600 hover:text-gray-900 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors">
                    Cancelar
                  </Link>
                  <SubmitButton className="px-5 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors">
                    Salvar alterações
                  </SubmitButton>
                </div>
              </form>

              {/* E-mail da escola */}
              <form action={updateEmail} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
                <div>
                  <h2 className="font-semibold text-gray-900 mb-1">E-mail da escola</h2>
                  <p className="text-xs text-gray-400">Usado como endereço de resposta nos e-mails de inscrição.</p>
                </div>
                <div className="flex items-end gap-3 flex-wrap">
                  <div className="flex-1 min-w-48">
                    <Field label="E-mail de contato" name="contact_email"
                      defaultValue={(escola as unknown as { contact_email: string | null }).contact_email ?? ''}
                      placeholder="eted.suabase@gmail.com" />
                  </div>
                  <SubmitButton className="px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap">
                    Salvar e-mail
                  </SubmitButton>
                </div>
                {(() => {
                  const email   = (escola as unknown as { contact_email: string | null }).contact_email
                  const verified = (escola as unknown as { contact_email_verified: boolean }).contact_email_verified
                  if (!email) return null
                  if (verified) return <p className="text-xs text-green-600 flex items-center gap-1"><CheckCircle2 className="size-3.5" /> E-mail verificado</p>
                  return (
                    <div className="flex items-center gap-3 flex-wrap">
                      <p className="text-xs text-orange-500 flex items-center gap-1"><AlertTriangle className="size-3.5 flex-shrink-0" /> Aguardando verificação — verifique a caixa de entrada de <strong>{email}</strong></p>
                      <SubmitButton formAction={reenviarVerificacao} pendingText="Enviando…"
                        className="text-xs text-brand-500 hover:text-brand-600 disabled:opacity-50 underline underline-offset-2 whitespace-nowrap">
                        Reenviar link
                      </SubmitButton>
                    </div>
                  )
                })()}
              </form>

              {/* Telefone de contato */}
              <form action={updatePhone} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
                <div>
                  <h2 className="font-semibold text-gray-900 mb-1">Telefone de contato</h2>
                  <p className="text-xs text-gray-400">Opcional. Aparece junto do e-mail no formulário de inscrição e nos e-mails, onde a pessoa é orientada a falar com a organização.</p>
                </div>
                <div className="flex items-end gap-3 flex-wrap">
                  <div className="flex-1 min-w-48">
                    <InternationalPhoneField phoneName="contact_phone" label="Telefone ou WhatsApp"
                      defaultPhone={(escola as unknown as { contact_phone: string | null }).contact_phone ?? ''} />
                  </div>
                  <SubmitButton className="px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap">
                    Salvar telefone
                  </SubmitButton>
                </div>
              </form>

              {/* Config formulário + Incorporar */}
              <section>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-semibold text-gray-900">Formulário de inscrição</h2>
                  <div className="flex flex-wrap gap-2">
                    {escola.school_type === 'evento' && (
                      <Link href={`/${slug}/escolas/${id}/formulario-evento`}
                        className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg transition-colors">
                        Formulário do evento (blocos)
                      </Link>
                    )}
                    <Link href={`/${slug}/escolas/${id}/formulario`}
                      className="text-xs font-semibold text-brand-600 hover:text-brand-800 bg-brand-50 hover:bg-brand-100 px-3 py-1.5 rounded-lg transition-colors">
                      <Settings className="size-3.5 inline -mt-0.5" /> Configurar campos
                    </Link>
                  </div>
                </div>
                <p className="text-xs text-gray-400 mb-4">Ative ou desative campos do formulário que os candidatos preenchem.</p>

                {publicUrl && (escola as unknown as { is_public: boolean }).is_public && (
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-gray-700 mb-2">Incorporar no site</p>
                    <EmbedCodeBox embedPath={`${publicUrl}/embed`} />
                  </div>
                )}
              </section>
            </div>

            {/* Sidebar */}
            <div className="space-y-4">
              {/* Liderança da Escola */}
              <div id="lideranca" className="bg-white rounded-xl border border-gray-200 p-5">
                <div className="mb-3 flex items-baseline justify-between gap-2">
                  <h2 className="text-sm font-semibold text-gray-700">Liderança da Escola</h2>
                  <Link href={`/${slug}/escolas/${id}/equipe#lideranca`} className="text-xs font-medium text-brand-600 hover:underline">Abrir na aba Equipe →</Link>
                </div>
                {leaders.length > 0 ? (
                  <ul className="mb-3 space-y-2">
                    {leaders.map(l => (
                      <li key={l.userId} className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-gray-900">{l.email}</p>
                        <form action={handleRemoveLeader}>
                          <input type="hidden" name="user_id" value={l.userId} />
                          <SubmitButton className="text-xs text-red-400 hover:text-red-600 transition-colors">
                            Remover
                          </SubmitButton>
                        </form>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-gray-400 mb-3">Sem líder atribuído.</p>
                )}
                {canAssignLeader && (
                  peopleForAssignment.length > 0 ? (
                    <details className={leaders.length > 0 ? 'border-t border-gray-100 pt-3' : ''}>
                      <summary className="text-sm text-brand-600 cursor-pointer select-none font-medium">
                        {leaders.length > 0 ? '+ Adicionar colíder' : 'Atribuir líder'}
                      </summary>
                      <form action={leaders.length > 0 ? handleAddCoLeader : handleAssignLeader} className="mt-3 space-y-2">
                        <SearchableSelectModal
                          name="person_id"
                          options={peopleForAssignment}
                          title="Selecionar pessoa"
                        />
                        <p className="text-xs text-gray-400">
                          Busca qualquer pessoa cadastrada na base. Quem ainda não tem login ganha um automaticamente
                          (usando o e-mail já no cadastro) — o papel dela vira Líder de Escola.
                        </p>
                        <SubmitButton className="w-full px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium rounded-lg transition-colors">
                          Confirmar
                        </SubmitButton>
                      </form>
                    </details>
                  ) : (
                    <p className="text-xs text-gray-400">Nenhuma outra pessoa cadastrada na base.</p>
                  )
                )}
              </div>

              {/* Obreiros da Escola */}
              <div className="bg-white rounded-xl border border-gray-200 p-5">
                <h2 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                  Obreiros da Escola
                  {pendingObreiroRequests.length > 0 && (
                    <span className="text-xs bg-yellow-100 text-yellow-700 px-1.5 py-0.5 rounded-full">
                      {pendingObreiroRequests.length}
                    </span>
                  )}
                </h2>

                {/* Membros ativos */}
                {staffMembers.length > 0 && (
                  <ul className="divide-y divide-gray-100 mb-3">
                    {staffMembers.map(s => (
                      <li key={s.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-sm font-medium text-gray-900">{s.people?.full_name ?? '—'}</span>
                          <span className="ml-1.5 text-xs bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded-full">{s.role}</span>
                        </div>
                        <form action={handleRemoveStaff} className="flex-shrink-0">
                          <input type="hidden" name="staff_id" value={s.id} />
                          <SubmitButton className="text-xs text-red-400 hover:text-red-600">Remover</SubmitButton>
                        </form>
                      </li>
                    ))}
                  </ul>
                )}

                {/* Solicitações pendentes do líder */}
                {pendingObreiroRequests.length > 0 && (
                  <div className={`space-y-2 ${staffMembers.length > 0 ? 'border-t border-gray-100 pt-3 mb-3' : 'mb-3'}`}>
                    <p className="text-xs font-medium text-gray-500">Solicitações pendentes</p>
                    {pendingObreiroRequests.map(req => (
                      <div key={req.id} className="border border-gray-100 rounded-lg p-2.5 space-y-2">
                        <div className="text-sm">
                          <p className="font-medium text-gray-800">{req.people?.full_name ?? '—'}</p>
                          <p className="text-xs text-gray-500">{req.role}{req.notes ? ` · "${req.notes}"` : ''}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <WhatsAppButton phone={requestPhoneByUser.get(req.requested_by)} />
                          <form action={handleApproveObreiro}>
                            <input type="hidden" name="request_id" value={req.id} />
                            <SubmitButton className="px-3 py-1 bg-green-500 text-white text-xs font-medium rounded-lg hover:bg-green-600">
                              Aprovar
                            </SubmitButton>
                          </form>
                          <form action={handleRejectObreiro} className="flex gap-1">
                            <input type="hidden" name="request_id" value={req.id} />
                            <input name="review_notes" placeholder="Motivo" required
                              className="w-24 border border-gray-300 rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-brand-400" />
                            <SubmitButton className="px-3 py-1 border border-red-200 text-red-500 text-xs font-medium rounded-lg hover:bg-red-50">
                              Recusar
                            </SubmitButton>
                          </form>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Adicionar diretamente (DH) */}
                {availablePeople.length > 0 && (
                  <details className={(staffMembers.length > 0 || pendingObreiroRequests.length > 0) ? 'border-t border-gray-100 pt-3' : ''}>
                    <summary className="text-sm text-brand-600 cursor-pointer select-none font-medium">+ Adicionar diretamente</summary>
                    <form action={handleAddStaff} className="mt-2 space-y-2">
                      <StaffRequestPersonField
                        options={availablePeople.map(p => ({ id: p.id, label: p.full_name, servesIn: servingUnitNames.get(p.id) ?? null }))}
                        inputClassName="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
                        todayStr={todayStr}
                      />
                      <div className="flex gap-2">
                        <input name="role" placeholder="Papel" defaultValue="Obreiro"
                          className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                        <SubmitButton className="px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium rounded-lg transition-colors">
                          Adicionar
                        </SubmitButton>
                      </div>
                    </form>
                  </details>
                )}

                {staffMembers.length === 0 && pendingObreiroRequests.length === 0 && availablePeople.length === 0 && (
                  <p className="text-sm text-gray-400">Nenhum obreiro ainda.</p>
                )}
              </div>

              {/* Link rápido para Reservas */}
              <div className="bg-white rounded-xl border border-gray-200 p-5">
                <h2 className="text-sm font-semibold text-gray-700 mb-2">Reservas</h2>
                <p className="text-xs text-gray-400 mb-3">Solicitações de espaço e quarto feitas por esta escola.</p>
                <Link href={`/${slug}/reservas`}
                  className="block text-center px-4 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 transition-colors">
                  Ver Reservas →
                </Link>
              </div>
            </div>
          </div>
            }
          />
        </main>
      )}

      {/* ════════ VISÃO LÍDER DE ESCOLA ═══════════════════════════════════════════════ */}
      {isLiderEted && (
        <main className="p-4 md:p-6 max-w-4xl overflow-y-auto flex-1">
          <SchoolConfigTabs
            turmasCount={turmas?.length ?? 0}
            initialTab={initialTab}
            turmas={
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-semibold text-gray-900">Turmas</h2>
                  <NovaTurmaModal action={createTurma} />
                </div>
                {turmas && turmas.length > 0 ? (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {turmas.map(t => (
                      <div key={t.id} className="group relative bg-white rounded-xl border border-gray-200 p-4 hover:border-brand-200 hover:bg-brand-50 transition-colors">
                        <Link href={`/${slug}/escolas/${id}/turmas/${t.id}`} className="absolute inset-0 rounded-xl" aria-label={`Abrir turma ${t.name}`} />
                        <p className="text-sm font-medium text-gray-900 group-hover:text-brand-700 transition-colors truncate pr-1">{t.name}</p>
                        <p className="text-xs text-gray-400 mt-0.5">
                          {[t.year, t.semester ? `${t.semester}º sem.` : null].filter(Boolean).join(' · ')}
                          {t.starts_at ? ` · Início: ${new Date(t.starts_at).toLocaleDateString('pt-BR')}` : ''}
                        </p>
                        <div className="relative z-10 pointer-events-auto flex items-center gap-1 mt-3">
                          <TurmaActiveToggle classId={t.id} active={t.active} organizationId={org.id} />
                          <Link
                            href={`/${slug}/escolas/${id}/turmas/${t.id}`}
                            title="Editar turma"
                            className="p-1.5 rounded-lg text-gray-400 hover:text-brand-600 hover:bg-brand-50 transition-colors"
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-gray-400">Nenhuma turma cadastrada ainda.</p>
                )}
              </div>
            }
            escola={
          <div className="space-y-4 md:space-y-6">
          {/* Dados da escola — mesmo formulário da visão de gestão */}
          <form action={updateSchool} className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
            <div className="p-5">
              <h2 className="font-semibold text-gray-900 mb-4">Informações gerais</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <Field label="Nome da escola *" name="name" defaultValue={escola.name} required />
                </div>
                <Field label="Sigla / Acrônimo" name="acronym" defaultValue={escola.acronym ?? ''} placeholder="Ex: ETED" />
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Endereço público (automático)</label>
                  <p className="text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 truncate">
                    {(escola as unknown as { slug: string | null }).slug || 'gerado ao salvar, a partir do nome'}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Categoria</label>
                  <select name="school_type" defaultValue={(escola as unknown as { school_type: string }).school_type}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400">
                    {SCHOOL_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                  <p className="text-[11px] text-gray-400 mt-1">Define o formato do formulário de inscrição.</p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Nome do tipo *</label>
                  <input name="type_name" required list="type-name-suggestions"
                    defaultValue={(escola as unknown as { type_name: string | null }).type_name ?? ''}
                    placeholder="Ex: ETED, Curso Técnico..."
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                  <datalist id="type-name-suggestions">
                    {existingTypeNames.map(name => <option key={name} value={name!} />)}
                  </datalist>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Subtítulo" name="subtitle" defaultValue={(escola as unknown as { subtitle: string | null }).subtitle ?? ''} placeholder="Uma frase que resume o propósito da escola" />
                </div>
                <Field label="Duração (texto, pra página pública)" name="duration_description" defaultValue={(escola as unknown as { duration_description: string | null }).duration_description ?? ''} placeholder="Ex: 20 semanas (5 meses)" />
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Carga horária total (horas)</label>
                  <HoursField name="duration_hours" defaultValue={(escola as unknown as { duration_hours: number | null }).duration_hours} />
                </div>
                <Field label="URL do vídeo promocional" name="promo_video_url" defaultValue={(escola as unknown as { promo_video_url: string | null }).promo_video_url ?? ''} placeholder="https://youtube.com/..." />
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-gray-500 mb-1">Imagem hero</label>
                  <FileInputField
                    name="hero_image"
                    accept="image/jpeg,image/png,image/webp"
                    tone="indigo"
                    icon={<ImageIcon size={16} aria-hidden />}
                    title="Imagem de capa da página pública"
                    badgeLabel="Opcional" readyLabel="Pronta"
                    dropLabel="Clique ou arraste uma imagem" dropHint="JPG, PNG ou WEBP"
                    attachedLabel="Imagem anexada"
                    changeLabel="Trocar" removeLabel="Remover"
                    crop={{
                      aspect: 16 / 9, title: 'Ajustar imagem hero', zoomLabel: 'Zoom',
                      confirmLabel: 'Confirmar', cancelLabel: 'Cancelar',
                      errorLabel: 'Não foi possível recortar a imagem.', editLabel: 'Ajustar recorte',
                    }}
                    existingFileUrl={(escola as unknown as { hero_image_url: string | null }).hero_image_url}
                    existingFileType={(escola as unknown as { hero_image_url: string | null }).hero_image_url ? 'image/jpeg' : null}
                  />
                  <p className="text-[11px] text-gray-400 mt-1">
                    Recomendado: 1600×900px (proporção 16:9), até 10MB. Se for criar no Canva, use o formato &ldquo;Apresentação (16:9)&rdquo; ou um tamanho customizado de 1600×900.
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5">
              <h2 className="font-semibold text-gray-900 mb-4">Conteúdo público</h2>
              <div className="space-y-4">
                <TextArea label="Descrição completa" name="long_description"
                  defaultValue={(escola as unknown as { long_description: string | null }).long_description ?? ''}
                  placeholder="O que é esta escola? Qual o objetivo do programa?" rows={5} />
                <TextArea label="Público-alvo" name="target_audience"
                  defaultValue={(escola as unknown as { target_audience: string | null }).target_audience ?? ''}
                  placeholder="Para quem é indicada esta escola?" rows={3} />
                <TextArea label="Objetivos (1 por linha)" name="objectives"
                  defaultValue={((escola as unknown as { objectives: string[] | null }).objectives ?? []).join('\n')}
                  placeholder={'Crescer no relacionamento com Deus\nSer desafiado para as missões'} rows={4} />
                <TextArea label="Pré-requisitos (1 por linha)" name="prerequisites"
                  defaultValue={((escola as unknown as { prerequisites: string[] | null }).prerequisites ?? []).join('\n')}
                  placeholder={'Cristão com 2+ anos de fé\nEnvolvido em uma igreja'} rows={4} />
              </div>
            </div>

            <div id="visibilidade" className="p-5">
              <h2 className="font-semibold text-gray-900 mb-4">Visibilidade</h2>
              <div className="flex flex-col gap-3">
                <Toggle name="is_public" label="Página pública ativa"
                  description="Aparece na listagem pública da base e a URL da escola fica acessível"
                  defaultChecked={(escola as unknown as { is_public: boolean }).is_public} />
                <Toggle name="active" label="Escola ativa"
                  description="Escola aparece no sistema de gestão"
                  defaultChecked={escola.active ?? true} />
              </div>
              <div className="mt-4 pt-4 border-t border-gray-100">
                <label className="block text-xs font-medium text-gray-500 mb-1">Página pública</label>
                <select name="public_form_mode"
                  defaultValue={(escola as unknown as { public_form_mode: string | null }).public_form_mode ?? 'completa'}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400">
                  <option value="completa">Página completa (descrição, estrutura, turma...)</option>
                  <option value="somente_formulario">Somente formulário — pula direto pra inscrição</option>
                </select>
                <p className="text-[11px] text-gray-400 mt-1">
                  &ldquo;Somente formulário&rdquo; é ideal pra eventos — a pessoa cai direto na coleta de
                  dados, sem página descrevendo o evento.
                </p>
              </div>
            </div>

            <div className="p-5 flex justify-end">
              <SubmitButton className="px-5 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors">
                Salvar alterações
              </SubmitButton>
            </div>
          </form>

          {/* E-mail da escola */}
          <form action={updateEmail} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <div>
              <h2 className="font-semibold text-gray-900 mb-1">E-mail da escola</h2>
              <p className="text-xs text-gray-400">Usado como endereço de resposta nos e-mails de inscrição.</p>
            </div>
            <div className="flex items-end gap-3 flex-wrap">
              <div className="flex-1 min-w-48">
                <Field label="E-mail de contato" name="contact_email"
                  defaultValue={(escola as unknown as { contact_email: string | null }).contact_email ?? ''}
                  placeholder="eted.suabase@gmail.com" />
              </div>
              <SubmitButton className="px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap">
                Salvar e-mail
              </SubmitButton>
            </div>
            {(() => {
              const email   = (escola as unknown as { contact_email: string | null }).contact_email
              const verified = (escola as unknown as { contact_email_verified: boolean }).contact_email_verified
              if (!email) return null
              if (verified) return <p className="text-xs text-green-600 flex items-center gap-1"><CheckCircle2 className="size-3.5" /> E-mail verificado</p>
              return (
                <div className="flex items-center gap-3 flex-wrap">
                  <p className="text-xs text-orange-500 flex items-center gap-1"><AlertTriangle className="size-3.5 flex-shrink-0" /> Aguardando verificação — verifique a caixa de entrada de <strong>{email}</strong></p>
                  <SubmitButton formAction={reenviarVerificacao} pendingText="Enviando…"
                    className="text-xs text-brand-500 hover:text-brand-600 disabled:opacity-50 underline underline-offset-2 whitespace-nowrap">
                    Reenviar link
                  </SubmitButton>
                </div>
              )
            })()}
          </form>

          {/* Telefone de contato */}
          <form action={updatePhone} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
            <div>
              <h2 className="font-semibold text-gray-900 mb-1">Telefone de contato</h2>
              <p className="text-xs text-gray-400">Opcional. Aparece junto do e-mail no formulário de inscrição e nos e-mails, onde a pessoa é orientada a falar com a organização.</p>
            </div>
            <div className="flex items-end gap-3 flex-wrap">
              <div className="flex-1 min-w-48">
                <InternationalPhoneField phoneName="contact_phone" label="Telefone ou WhatsApp"
                  defaultPhone={(escola as unknown as { contact_phone: string | null }).contact_phone ?? ''} />
              </div>
              <SubmitButton className="px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap">
                Salvar telefone
              </SubmitButton>
            </div>
          </form>

          {/* Formulário de inscrição */}
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-1">
              <h2 className="font-semibold text-gray-900">Formulário de inscrição</h2>
              <div className="flex flex-wrap gap-2">
                {escola.school_type === 'evento' && (
                  <Link href={`/${slug}/escolas/${id}/formulario-evento`}
                    className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg transition-colors">
                    Formulário do evento (blocos)
                  </Link>
                )}
                <Link href={`/${slug}/escolas/${id}/formulario`}
                  className="text-xs font-semibold text-brand-600 hover:text-brand-800 bg-brand-50 hover:bg-brand-100 px-3 py-1.5 rounded-lg transition-colors">
                  <Settings className="size-3.5 inline -mt-0.5" /> Configurar campos
                </Link>
              </div>
            </div>
            <p className="text-xs text-gray-400">Ative ou desative campos do formulário que os candidatos preenchem.</p>
          </div>

          {/* Obreiros da Escola */}
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-3">Obreiros da Escola ({staffMembers.length})</h2>

            {/* Lista atual (read-only) */}
            {staffMembers.length > 0 ? (
              <ul className="divide-y divide-gray-100 mb-3">
                {staffMembers.map(s => (
                  <li key={s.id} className="py-2.5 flex items-center gap-2">
                    <span className="text-sm font-medium text-gray-900 flex-1">{s.people?.full_name ?? '—'}</span>
                    <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">{s.role}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gray-400 mb-3">Nenhum obreiro ainda.</p>
            )}

            {/* Solicitar adição */}
            {availablePeople.length > 0 && (
              <details className={staffMembers.length > 0 ? 'border-t border-gray-100 pt-3' : ''}>
                <summary className="text-sm text-brand-600 cursor-pointer select-none font-medium">+ Solicitar adição de obreiro</summary>
                <form action={handleRequestObreiro} className="mt-3 space-y-2">
                  <StaffRequestPersonField
                    options={availablePeople.map(p => ({ id: p.id, label: p.full_name, servesIn: servingUnitNames.get(p.id) ?? null }))}
                    inputClassName="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
                    todayStr={todayStr}
                  />
                  <input name="role" placeholder="Papel (ex: Instrutor, Monitor)" defaultValue="Obreiro"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                  <input name="notes" placeholder="Observação (opcional)"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                  <SubmitButton className="w-full px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium rounded-lg transition-colors">
                    Enviar solicitação
                  </SubmitButton>
                </form>
              </details>
            )}

            {/* Minhas solicitações — status e motivo de recusa */}
            {myObreiroRequests.length > 0 && (
              <div className="border-t border-gray-100 pt-3 mt-3">
                <p className="text-xs font-medium text-gray-500 mb-2">Minhas solicitações</p>
                <ul className="space-y-2">
                  {myObreiroRequests.map(req => {
                    const isPending = req.status === 'pendente'
                    const isRejected = req.status === 'rejeitado'
                    return (
                      <li key={req.id} className={`rounded-lg p-2.5 text-sm border ${isRejected ? 'border-red-100 bg-red-50' : 'border-gray-100'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-medium text-gray-800">{req.people?.full_name ?? '—'}</span>
                            <span className="ml-1.5 text-xs text-gray-500">{req.role}</span>
                          </div>
                          <span className={`text-xs px-1.5 py-0.5 rounded-full whitespace-nowrap ${
                            isPending ? 'bg-yellow-100 text-yellow-700' :
                            isRejected ? 'bg-red-100 text-red-600' :
                            'bg-green-100 text-green-700'
                          }`}>
                            {isPending ? 'Aguardando' : isRejected ? 'Recusado' : 'Aprovado'}
                          </span>
                        </div>
                        {isRejected && req.review_notes && (
                          <p className="text-xs text-red-600 mt-1">Motivo: {req.review_notes}</p>
                        )}
                        {isPending && (
                          <form action={handleCancelObreiro} className="mt-1">
                            <input type="hidden" name="request_id" value={req.id} />
                            <SubmitButton className="text-xs text-gray-400 hover:text-red-500">Cancelar</SubmitButton>
                          </form>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
          </div>

          {/* Incorporar no site */}
          {publicUrl && (escola as unknown as { is_public: boolean }).is_public && (
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-3">Incorporar no site</h2>
              <p className="text-xs text-gray-400 mb-3">
                Cole o código abaixo no site da base para exibir o formulário de pré-inscrição.
              </p>
              <EmbedCodeBox embedPath={`${publicUrl}/embed`} />
            </div>
          )}

          {/* Reservas */}
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-1">Reservas</h2>
            <p className="text-xs text-gray-400 mb-3">
              Solicite espaços para atividades ou quartos para professores convidados.
            </p>
            <Link href={`/${slug}/reservas`}
              className="block text-center w-full px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium rounded-lg transition-colors">
              Solicitar / Ver Reservas →
            </Link>
          </div>
          </div>
            }
          />
        </main>
      )}

      {/* ════════ VISÃO OBREIRO DE ESCOLA ═══════════════════════════════════════════════ */}
      {isObreiroEted && (
        <main className="p-4 md:p-6 space-y-4 max-w-2xl mx-auto overflow-y-auto flex-1">

          {/* Info da escola */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold text-gray-900">{escola.name}</h2>
              {(escola as unknown as { subtitle: string | null }).subtitle && (
                <p className="text-sm text-gray-500 mt-1">{(escola as unknown as { subtitle: string | null }).subtitle}</p>
              )}
            </div>
            <span className={`flex-shrink-0 text-xs px-2 py-0.5 rounded-full font-medium ${escola.active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
              {escola.active ? 'Ativa' : 'Inativa'}
            </span>
          </div>

          {/* Turmas — links rápidos */}
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-3">Turmas ({turmas?.length ?? 0})</h2>
            {turmas && turmas.length > 0 ? (
              <ul className="divide-y divide-gray-100">
                {turmas.map(t => (
                  <li key={t.id}>
                    <Link href={`/${slug}/escolas/${id}/turmas/${t.id}`}
                      className="flex items-center justify-between py-2.5 hover:text-brand-600 transition-colors group">
                      <div>
                        <p className="text-sm font-medium text-gray-900 group-hover:text-brand-700">{t.name}</p>
                        <p className="text-xs text-gray-400">
                          {[t.year, t.semester ? `${t.semester}º sem.` : null].filter(Boolean).join(' · ')}
                          {t.starts_at ? ` · Início: ${new Date(t.starts_at).toLocaleDateString('pt-BR')}` : ''}
                        </p>
                      </div>
                      <span className="text-gray-300 group-hover:text-brand-400">→</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-gray-400">Nenhuma turma cadastrada.</p>
            )}
          </div>

          {/* Incorporar no site */}
          {publicUrl && (escola as unknown as { is_public: boolean }).is_public && (
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-3">Incorporar no site</h2>
              <p className="text-xs text-gray-400 mb-3">
                Cole este código no site da base para exibir o formulário de pré-inscrição diretamente.
              </p>
              <EmbedCodeBox embedPath={`${publicUrl}/embed`} />
            </div>
          )}

          {/* Reservas */}
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-1">Reservas</h2>
            <p className="text-xs text-gray-400 mb-3">
              Solicite espaços para atividades ou quartos para professores convidados.
            </p>
            <Link href={`/${slug}/reservas`}
              className="block text-center w-full px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium rounded-lg transition-colors">
              Solicitar / Ver Reservas →
            </Link>
          </div>
        </main>
      )}
    </>
  )
}

function Field({ label, name, defaultValue, placeholder, required }: {
  label: string; name: string; defaultValue?: string; placeholder?: string; required?: boolean
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-500 mb-1">{label}</label>
      <input name={name} defaultValue={defaultValue} placeholder={placeholder} required={required}
        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
    </div>
  )
}

function TextArea({ label, name, defaultValue, placeholder, rows }: {
  label: string; name: string; defaultValue?: string; placeholder?: string; rows?: number
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-500 mb-1">{label}</label>
      <textarea name={name} defaultValue={defaultValue} placeholder={placeholder} rows={rows ?? 3}
        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 resize-none" />
    </div>
  )
}

function Toggle({ name, label, description, defaultChecked }: {
  name: string; label: string; description?: string; defaultChecked?: boolean
}) {
  return (
    <label className="flex items-start gap-3 cursor-pointer group">
      <div className="relative mt-0.5">
        <input type="checkbox" name={name} defaultChecked={defaultChecked} className="sr-only peer" />
        <div className="w-10 h-6 bg-gray-200 peer-checked:bg-brand-500 rounded-full transition-colors" />
        <div className="absolute left-1 top-1 w-4 h-4 bg-white rounded-full shadow transition-transform peer-checked:translate-x-4" />
      </div>
      <div>
        <p className="text-sm font-medium text-gray-900">{label}</p>
        {description && <p className="text-xs text-gray-500">{description}</p>}
      </div>
    </label>
  )
}
