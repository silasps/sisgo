import { createAdminClient } from '@/lib/supabase/admin'

// Passagens por outras instituições do SISGO, pelo CPF (migration 177).
//
// Regra de privacidade (decisão do usuário): a instituição que recebe uma
// inscrição vê de cada passagem SÓ o nome/cidade da instituição, o vínculo
// (aluno/obreiro), o período e o contato de referência indicado por ela.
// Nunca motivo de saída, saúde, financeiro, documentos ou anotações — para
// saber mais, fala com o contato. A consulta só roda com o consentimento
// dado no formulário (caixa aceite_historico_instituicoes).

export type CrossOrgLink = { type: 'obreiro' | 'aluno'; from: string | null; to: string | null }
export type CrossOrgContact = { name: string | null; role: string | null; phone: string | null; email: string | null; isReference: boolean }
export type CrossOrgPlace = {
  name: string
  city: string | null
  state: string | null
  country: string | null
  links: CrossOrgLink[]
  contact: CrossOrgContact
}
export type CrossOrgCheck = {
  consented: boolean
  places: CrossOrgPlace[]
  sameOrgPersonIds: string[]
  checkedAt: string
  notifiedAt: string | null
}

type Db = ReturnType<typeof createAdminClient>

export const CONSENT_FIELD = 'aceite_historico_instituicoes'

const minDate = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b)
const maxDate = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b)

async function linksInOrg(db: Db, orgId: string, personIds: string[]): Promise<CrossOrgLink[]> {
  const today = new Date().toISOString().slice(0, 10)
  const [{ data: staff }, { data: classes }] = await Promise.all([
    db.from('staff_profiles').select('active, joined_at, left_at, created_at').eq('organization_id', orgId).in('person_id', personIds),
    db.from('class_students').select('enrolled_at, school_classes!inner(starts_at, ends_at, schools!inner(organization_id))')
      .in('person_id', personIds).eq('school_classes.schools.organization_id', orgId),
  ])
  const links: CrossOrgLink[] = []

  let staffFrom: string | null = null
  let staffTo: string | null = null
  let staffActive = false
  for (const s of (staff ?? []) as Array<{ active: boolean; joined_at: string | null; left_at: string | null; created_at: string }>) {
    staffFrom = minDate(staffFrom, s.joined_at ?? s.created_at.slice(0, 10))
    if (s.active) staffActive = true
    else staffTo = maxDate(staffTo, s.left_at)
  }
  if (staff?.length) links.push({ type: 'obreiro', from: staffFrom, to: staffActive ? null : staffTo })

  let classFrom: string | null = null
  let classTo: string | null = null
  let ongoing = false
  for (const c of (classes ?? []) as unknown as Array<{ enrolled_at: string | null; school_classes: { starts_at: string | null; ends_at: string | null } }>) {
    classFrom = minDate(classFrom, c.school_classes.starts_at ?? c.enrolled_at?.slice(0, 10) ?? null)
    if (!c.school_classes.ends_at || c.school_classes.ends_at >= today) ongoing = true
    else classTo = maxDate(classTo, c.school_classes.ends_at)
  }
  if (classes?.length) links.push({ type: 'aluno', from: classFrom, to: ongoing ? null : classTo })

  return links
}

type OrgRow = {
  id: string; name: string; city: string | null; state: string | null; country: string | null; active: boolean
  phone: string | null; email: string | null
  reference_contact_name: string | null; reference_contact_role: string | null
  reference_contact_phone: string | null; reference_contact_email: string | null
}

function contactOf(o: OrgRow): CrossOrgContact {
  const hasReference = !!(o.reference_contact_phone || o.reference_contact_email)
  return hasReference
    ? { name: o.reference_contact_name, role: o.reference_contact_role, phone: o.reference_contact_phone, email: o.reference_contact_email, isReference: true }
    : { name: null, role: null, phone: o.phone, email: o.email, isReference: false }
}

export function readConsent(formData: unknown, type: 'obreiro' | 'aluno'): boolean {
  const fd = (formData as Record<string, Record<string, unknown>> | null) ?? {}
  return (type === 'obreiro' ? fd.s10 : fd.s16)?.[CONSENT_FIELD] === 'sim'
}
export function readCpf(formData: unknown, type: 'obreiro' | 'aluno'): string | null {
  const fd = (formData as Record<string, Record<string, unknown>> | null) ?? {}
  const raw = (type === 'obreiro' ? fd.s2 : fd.s5)?.cpf
  const digits = typeof raw === 'string' ? raw.replace(/\D/g, '') : ''
  return digits.length === 11 ? digits : null
}

/**
 * Consulta e grava o resultado para uma inscrição. Sem consentimento só
 * procura duplicado dentro da própria instituição (dado dela mesma).
 * `notify`: avisa a gestão (push + e-mail) na primeira vez que achar
 * passagens — desligado quando a consulta roda só porque alguém abriu a tela.
 */
export async function runCrossOrgCheck(params: {
  organizationId: string
  applicationType: 'obreiro' | 'aluno'
  applicationId: string
  personId: string | null
  personName: string
  cpf: string | null
  consented: boolean
  slug: string
  notify: boolean
}): Promise<CrossOrgCheck> {
  const db = createAdminClient()
  const empty: CrossOrgCheck = { consented: params.consented, places: [], sameOrgPersonIds: [], checkedAt: new Date().toISOString(), notifiedAt: null }

  let places: CrossOrgPlace[] = []
  let sameOrgPersonIds: string[] = []
  if (params.cpf) {
    const { data: matches } = await db.rpc('find_people_by_cpf', { p_cpf: params.cpf })
    const rows = (matches ?? []) as Array<{ organization_id: string; person_id: string }>
    sameOrgPersonIds = [...new Set(rows
      .filter(r => r.organization_id === params.organizationId && r.person_id !== params.personId)
      .map(r => r.person_id))]

    if (params.consented) {
      const byOrg = new Map<string, Set<string>>()
      for (const r of rows) {
        if (r.organization_id === params.organizationId) continue
        if (!byOrg.has(r.organization_id)) byOrg.set(r.organization_id, new Set())
        byOrg.get(r.organization_id)!.add(r.person_id)
      }
      if (byOrg.size) {
        const { data: orgs } = await db.from('organizations')
          .select('id, name, city, state, country, active, phone, email, reference_contact_name, reference_contact_role, reference_contact_phone, reference_contact_email')
          .in('id', [...byOrg.keys()])
        for (const o of (orgs ?? []) as OrgRow[]) {
          if (!o.active) continue
          const links = await linksInOrg(db, o.id, [...byOrg.get(o.id)!])
          // Só pré-inscrição lá, sem ter sido aluno nem obreiro: não é passagem.
          if (!links.length) continue
          places.push({ name: o.name, city: o.city, state: o.state, country: o.country, links, contact: contactOf(o) })
        }
        places = places.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      }
    }
  }

  const { data: existing } = await db.from('cross_org_history_checks').select('notified_at')
    .eq('application_type', params.applicationType).eq('application_id', params.applicationId).maybeSingle()
  const checkedAt = new Date().toISOString()
  await db.from('cross_org_history_checks').upsert({
    organization_id: params.organizationId,
    application_type: params.applicationType,
    application_id: params.applicationId,
    person_id: params.personId,
    consented: params.consented,
    places,
    same_org_person_ids: sameOrgPersonIds,
    checked_at: checkedAt,
  }, { onConflict: 'application_type,application_id' })

  let notifiedAt = existing?.notified_at ?? null
  if (params.notify && places.length && !notifiedAt) {
    await notifyManagement({ ...params, places }).catch(() => {})
    notifiedAt = new Date().toISOString()
    await db.from('cross_org_history_checks').update({ notified_at: notifiedAt })
      .eq('application_type', params.applicationType).eq('application_id', params.applicationId)
  }

  return { ...empty, places, sameOrgPersonIds, checkedAt, notifiedAt }
}

export async function getCrossOrgCheck(applicationType: 'obreiro' | 'aluno', applicationId: string): Promise<CrossOrgCheck | null> {
  const { data } = await createAdminClient().from('cross_org_history_checks')
    .select('consented, places, same_org_person_ids, checked_at, notified_at')
    .eq('application_type', applicationType).eq('application_id', applicationId).maybeSingle()
  if (!data) return null
  return {
    consented: data.consented,
    places: (data.places ?? []) as CrossOrgPlace[],
    sameOrgPersonIds: (data.same_org_person_ids ?? []) as string[],
    checkedAt: data.checked_at,
    notifiedAt: data.notified_at,
  }
}

/** Passagens já encontradas para a pessoa (qualquer inscrição dela aqui). */
export async function getCrossOrgPlacesForPerson(organizationId: string, personId: string): Promise<CrossOrgPlace[]> {
  const { data } = await createAdminClient().from('cross_org_history_checks')
    .select('places, checked_at').eq('organization_id', organizationId).eq('person_id', personId)
    .order('checked_at', { ascending: false }).limit(1).maybeSingle()
  return ((data?.places ?? []) as CrossOrgPlace[])
}

/**
 * Consulta na hora da inscrição (envio do formulário). Best-effort: nunca
 * derruba o envio. Chamada por enviarFormularioObreiro e enviarFormulario.
 */
export async function checkOnSubmit(params: {
  organizationId: string
  applicationType: 'obreiro' | 'aluno'
  applicationId: string
  personId: string | null
  formData: unknown
  slug: string
}) {
  try {
    const fd = (params.formData as Record<string, Record<string, unknown>> | null) ?? {}
    const personName = String((params.applicationType === 'obreiro' ? fd.s2?.nome : fd.s1?.nome) ?? fd.prefill?.nome ?? 'Candidato')
    await runCrossOrgCheck({
      ...params,
      personName,
      cpf: readCpf(params.formData, params.applicationType),
      consented: readConsent(params.formData, params.applicationType),
      notify: true,
    })
  } catch { /* não bloqueia o envio */ }
}

// ── Aviso à gestão da instituição que recebe ─────────────────────────────

export function formatLinkPeriod(l: CrossOrgLink) {
  const m = (d: string | null) => {
    if (!d) return '?'
    const [y, mo] = d.slice(0, 10).split('-')
    return `${mo}/${y}`
  }
  return `${l.type === 'obreiro' ? 'Obreiro(a)' : 'Aluno(a)'} · ${m(l.from)} – ${l.to ? m(l.to) : 'atual'}`
}

async function notifyManagement(p: {
  organizationId: string; applicationType: 'obreiro' | 'aluno'; applicationId: string
  personName: string; slug: string; places: CrossOrgPlace[]
}) {
  const db = createAdminClient()
  const placeNames = p.places.map(x => x.name).join(', ')
  // Push (fila notification_events, cron /api/push/process).
  await db.from('notification_events').insert({
    event_type: 'cross_org_history',
    payload: {
      organization_id: p.organizationId,
      record_id: p.applicationId,
      application_type: p.applicationType,
      person_name: p.personName,
      places: placeNames,
    },
  })

  // E-mail para a gestão (o push só chega a quem tem o app).
  const { getRecipientUserIds } = await import('@/lib/notifications/recipients')
  const userIds = await getRecipientUserIds('cross_org_history', p.organizationId)
  if (!userIds.length) return
  const emails: string[] = []
  for (const id of userIds) {
    const { data } = await db.auth.admin.getUserById(id)
    if (data.user?.email) emails.push(data.user.email)
  }
  if (!emails.length) return
  const { data: org } = await db.from('organizations').select('name, email').eq('id', p.organizationId).maybeSingle()
  const path = p.applicationType === 'obreiro'
    ? `/${p.slug}/inscricoes/formulario-obreiro/${p.applicationId}`
    : `/${p.slug}/inscricoes/formulario/${p.applicationId}`
  const { sendCrossOrgHistoryEmail } = await import('@/lib/email/sendCrossOrgHistoryEmail')
  await sendCrossOrgHistoryEmail({
    to: emails,
    organizationId: p.organizationId,
    organizationName: org?.name ?? 'Instituição',
    replyTo: org?.email || 'noreply@sisgomission.com',
    personName: p.personName,
    applicationLabel: p.applicationType === 'obreiro' ? 'inscrição de obreiro' : 'inscrição de aluno',
    url: `https://www.sisgomission.com${path}`,
    places: p.places,
  })
}

/**
 * Para a tela da inscrição: usa o resultado já gravado ou, se a inscrição
 * foi enviada antes de existir a consulta, consulta agora (sem avisar a
 * gestão — quem abriu a tela já está vendo). Devolve os duplicados com nome.
 */
export async function loadCrossOrgForApplication(params: {
  organizationId: string
  applicationType: 'obreiro' | 'aluno'
  applicationId: string
  personId: string | null
  formData: unknown
  submitted: boolean
  slug: string
}): Promise<{ places: CrossOrgPlace[]; sameOrgPeople: { id: string; name: string }[] }> {
  let check = await getCrossOrgCheck(params.applicationType, params.applicationId)
  if (!check && params.submitted) {
    const fd = (params.formData as Record<string, Record<string, unknown>> | null) ?? {}
    check = await runCrossOrgCheck({
      organizationId: params.organizationId,
      applicationType: params.applicationType,
      applicationId: params.applicationId,
      personId: params.personId,
      personName: String((params.applicationType === 'obreiro' ? fd.s2?.nome : fd.s1?.nome) ?? 'Candidato'),
      cpf: readCpf(params.formData, params.applicationType),
      consented: readConsent(params.formData, params.applicationType),
      slug: params.slug,
      notify: false,
    }).catch(() => null)
  }
  if (!check) return { places: [], sameOrgPeople: [] }
  let sameOrgPeople: { id: string; name: string }[] = []
  if (check.sameOrgPersonIds.length) {
    const { data } = await createAdminClient().from('people').select('id, full_name')
      .in('id', check.sameOrgPersonIds).eq('organization_id', params.organizationId)
    sameOrgPeople = (data ?? []).map(p => ({ id: p.id as string, name: p.full_name as string }))
  }
  return { places: check.places, sameOrgPeople }
}
