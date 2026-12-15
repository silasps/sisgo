'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { getSchoolLink, getMinistryLink } from '@/lib/auth/unit-access'
import { todayIso } from '@/lib/staff/leavePolicy'
import {
  ACTIVITY_KINDS, FIXED_SECTIONS, ensureUnitReport, getReportByYear, getReportableUnits, getUnitReports,
  questionsForUnit, type ActivityKind, type ExtraQuestion, type SectionKind, type UnitType,
} from './data'
import { countryOptions } from './geo'
import { notifyUnitLeaders } from './notify'

export type ReportActionState = { error?: string; ok?: boolean; message?: string } | null

/** 'base' = registro da base como um todo (só a gestão). */
type Scope = UnitType | 'base'

async function session(slug: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: org } = await createAdminClient().from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) return null
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  return { user, orgId: org.id as string, role, preview, isManagement: isManagementRole(role) }
}

type Session = NonNullable<Awaited<ReturnType<typeof session>>>

/** Gestão sempre; fora dela, só o líder da própria unidade. */
async function canEdit(s: Session, scope: Scope, unitId: string | null): Promise<boolean> {
  if (s.isManagement) return true
  if (!unitId || scope === 'base') return false
  const ctx = { userId: s.user.id, orgId: s.orgId, role: s.role, preview: s.preview }
  return scope === 'school'
    ? (await getSchoolLink(ctx, unitId)) === 'lider'
    : (await getMinistryLink(ctx, unitId)) === 'lider'
}

const done = (slug: string) => revalidatePath(`/${slug}`, 'layout')
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()
const intOrNull = (v: string) => {
  if (v === '') return null
  const n = Number(v.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : NaN
}
const isoDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v)
const VALID_COUNTRIES = new Set(countryOptions().map(c => c.iso))

// ── Registros do ano (práticos, impactos, eventos) ───────────────────────

export async function saveActivity(slug: string, scope: Scope, unitId: string | null, _prev: ReportActionState, fd: FormData): Promise<ReportActionState> {
  const s = await session(slug)
  if (!s) return { error: 'Sessão expirada. Entre de novo.' }
  if (!(await canEdit(s, scope, unitId))) return { error: 'Só o líder da unidade ou a gestão pode registrar.' }

  const kind = str(fd, 'kind') as ActivityKind
  const title = str(fd, 'title')
  const country = (str(fd, 'country') || 'BR').toUpperCase()
  const startsOn = str(fd, 'starts_on')
  const endsOn = str(fd, 'ends_on')
  const peopleReached = intOrNull(str(fd, 'people_reached'))
  const teamSize = intOrNull(str(fd, 'team_size'))
  if (!ACTIVITY_KINDS.includes(kind)) return { error: 'Escolha o tipo.' }
  if (!title) return { error: 'Dê um nome (ex.: "Impacto de Carnaval", "Prático na Ilha do Marajó").' }
  if (!VALID_COUNTRIES.has(country)) return { error: 'País inválido.' }
  if (!isoDate(startsOn)) return { error: 'Informe a data de início.' }
  if (endsOn && (!isoDate(endsOn) || endsOn < startsOn)) return { error: 'A data de fim tem que ser igual ou depois do início.' }
  if (Number.isNaN(peopleReached) || Number.isNaN(teamSize)) return { error: 'Use só números nos campos de quantidade.' }

  const row = {
    organization_id: s.orgId,
    school_id: scope === 'school' ? unitId : null,
    ministry_id: scope === 'ministry' ? unitId : null,
    kind, title,
    city: str(fd, 'city') || null,
    state: country === 'BR' ? (str(fd, 'state') || null) : null,
    country,
    starts_on: startsOn,
    ends_on: endsOn || null,
    people_reached: peopleReached,
    team_size: teamSize,
    notes: str(fd, 'notes') || null,
    updated_at: new Date().toISOString(),
  }
  const db = createAdminClient()
  const id = str(fd, 'id')
  if (id) {
    let q = db.from('unit_activities').update(row).eq('id', id).eq('organization_id', s.orgId)
    q = scope === 'school' ? q.eq('school_id', unitId!) : scope === 'ministry' ? q.eq('ministry_id', unitId!) : q.is('school_id', null).is('ministry_id', null)
    const { error } = await q
    if (error) return { error: 'Não foi possível salvar. Tente de novo.' }
  } else {
    const { error } = await db.from('unit_activities').insert({ ...row, created_by: s.user.id })
    if (error) return { error: 'Não foi possível salvar. Tente de novo.' }
  }
  done(slug)
  return { ok: true }
}

export async function deleteActivity(slug: string, scope: Scope, unitId: string | null, fd: FormData): Promise<void> {
  const s = await session(slug)
  if (!s || !(await canEdit(s, scope, unitId))) return
  let q = createAdminClient().from('unit_activities').delete().eq('id', str(fd, 'id')).eq('organization_id', s.orgId)
  q = scope === 'school' ? q.eq('school_id', unitId!) : scope === 'ministry' ? q.eq('ministry_id', unitId!) : q.is('school_id', null).is('ministry_id', null)
  await q
  done(slug)
}

// ── Turmas (nº de alunos) ─────────────────────────────────────────────────

/** Nº de alunos informado pelo líder (vazio = vale o nº de matrículas). */
export async function saveClassCount(slug: string, schoolId: string, _prev: ReportActionState, fd: FormData): Promise<ReportActionState> {
  const s = await session(slug)
  if (!s) return { error: 'Sessão expirada. Entre de novo.' }
  if (!(await canEdit(s, 'school', schoolId))) return { error: 'Só o líder da escola ou a gestão pode alterar.' }
  const count = intOrNull(str(fd, 'reported_student_count'))
  if (Number.isNaN(count)) return { error: 'Use só números.' }
  const { error } = await createAdminClient().from('school_classes')
    .update({ reported_student_count: count }).eq('id', str(fd, 'class_id')).eq('school_id', schoolId)
  if (error) return { error: 'Não foi possível salvar.' }
  done(slug)
  return { ok: true }
}

/**
 * Turma que aconteceu sem passar pelo sistema (ex.: antes de usar o SISGO):
 * entra só para o balanço — inativa, sem inscrição, com o nº de alunos.
 */
export async function addLegacyClass(slug: string, schoolId: string, _prev: ReportActionState, fd: FormData): Promise<ReportActionState> {
  const s = await session(slug)
  if (!s) return { error: 'Sessão expirada. Entre de novo.' }
  if (!(await canEdit(s, 'school', schoolId))) return { error: 'Só o líder da escola ou a gestão pode adicionar.' }
  const name = str(fd, 'name')
  const startsAt = str(fd, 'starts_at')
  const endsAt = str(fd, 'ends_at')
  const count = intOrNull(str(fd, 'reported_student_count'))
  if (!name) return { error: 'Dê um nome para a turma (ex.: "Turma Jul/2026").' }
  if (!isoDate(startsAt) || !isoDate(endsAt) || endsAt < startsAt) return { error: 'Informe o início e o fim da turma.' }
  if (count === null || Number.isNaN(count)) return { error: 'Informe quantos alunos a turma teve.' }
  const { data: school } = await createAdminClient().from('schools').select('id').eq('id', schoolId).eq('organization_id', s.orgId).maybeSingle()
  if (!school) return { error: 'Escola não encontrada.' }
  const { error } = await createAdminClient().from('school_classes').insert({
    school_id: schoolId, name, starts_at: startsAt, ends_at: endsAt,
    year: Number(startsAt.slice(0, 4)),
    reported_student_count: count,
    active: false, registrations_open: false, online_applications: false,
  })
  if (error) return { error: 'Não foi possível adicionar a turma.' }
  done(slug)
  return { ok: true }
}

// ── Balanço da unidade ────────────────────────────────────────────────────

export async function saveUnitReport(slug: string, scope: UnitType, unitId: string, _prev: ReportActionState, fd: FormData): Promise<ReportActionState> {
  const s = await session(slug)
  if (!s) return { error: 'Sessão expirada. Entre de novo.' }
  if (!(await canEdit(s, scope, unitId))) return { error: 'Só o líder da unidade ou a gestão pode preencher.' }
  const db = createAdminClient()
  const { data: report } = await db.from('annual_reports').select('id, organization_id, year, period_start, period_end, deadline, status, extra_questions, opened_at, closed_at')
    .eq('id', str(fd, 'report_id')).eq('organization_id', s.orgId).maybeSingle()
  if (!report) return { error: 'Fechamento não encontrado.' }
  if (report.status !== 'aberto') return { error: 'A base já encerrou este balanço.' }

  const peopleServed = intOrNull(str(fd, 'people_served'))
  if (Number.isNaN(peopleServed)) return { error: 'Use só números em "pessoas atendidas".' }
  const answers: Record<string, string | number | null> = {}
  for (const q of questionsForUnit(report as never, scope)) {
    const v = str(fd, `q_${q.id}`)
    if (q.type === 'numero') {
      const n = intOrNull(v)
      if (Number.isNaN(n)) return { error: `Use só números em "${q.label}".` }
      answers[q.id] = n
    } else {
      answers[q.id] = v || null
    }
  }

  const unitRow = await ensureUnitReport(report as never, { type: scope, id: unitId })
  if (!unitRow) return { error: 'Não foi possível abrir o balanço desta unidade.' }
  const confirm = str(fd, 'intent') === 'confirmar'
  const now = new Date().toISOString()
  const { error } = await db.from('annual_report_units').update({
    people_served: peopleServed,
    activities_offered: str(fd, 'activities_offered') || null,
    highlights: str(fd, 'highlights') || null,
    answers,
    updated_by: s.user.id,
    updated_at: now,
    ...(confirm
      ? { status: 'confirmado', confirmed_by: s.user.id, confirmed_at: now }
      : unitRow.status === 'pendente' ? { status: 'rascunho' } : {}),
  }).eq('id', unitRow.id)
  if (error) return { error: 'Não foi possível salvar.' }
  done(slug)
  return { ok: true, message: confirm ? 'Balanço confirmado. Obrigado!' : 'Salvo.' }
}

// ── Fechamento (gestão) ───────────────────────────────────────────────────

function parseQuestions(raw: string): ExtraQuestion[] | null {
  try {
    const list = JSON.parse(raw || '[]') as Array<Partial<ExtraQuestion>>
    if (!Array.isArray(list)) return null
    return list
      .filter(q => q && typeof q.label === 'string' && q.label.trim())
      .slice(0, 30)
      .map(q => ({
        id: typeof q.id === 'string' && q.id ? q.id : crypto.randomUUID().slice(0, 8),
        label: q.label!.trim().slice(0, 300),
        type: q.type === 'numero' ? 'numero' : 'texto',
        scope: q.scope === 'escolas' || q.scope === 'ministerios' ? q.scope : 'todas',
      }))
  } catch {
    return null
  }
}

export async function openAnnualReport(slug: string, _prev: ReportActionState, fd: FormData): Promise<ReportActionState> {
  const s = await session(slug)
  if (!s) return { error: 'Sessão expirada. Entre de novo.' }
  if (!s.isManagement) return { error: 'Só a gestão da base abre o balanço.' }
  const year = Number(str(fd, 'year'))
  const periodStart = str(fd, 'period_start')
  const periodEnd = str(fd, 'period_end')
  const deadline = str(fd, 'deadline')
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return { error: 'Ano inválido.' }
  if (!isoDate(periodStart) || !isoDate(periodEnd) || periodEnd < periodStart) return { error: 'Período inválido.' }
  if (!isoDate(deadline) || deadline < todayIso()) return { error: 'O prazo tem que ser hoje ou depois.' }
  const questions = parseQuestions(str(fd, 'questions'))
  if (!questions) return { error: 'Perguntas inválidas.' }
  if (await getReportByYear(s.orgId, year)) return { error: `O balanço de ${year} já foi aberto.` }

  const db = createAdminClient()
  const { data: report, error } = await db.from('annual_reports').insert({
    organization_id: s.orgId, year, period_start: periodStart, period_end: periodEnd, deadline,
    extra_questions: questions, opened_by: s.user.id,
  }).select('id, organization_id, year, period_start, period_end, deadline, status, extra_questions, opened_at, closed_at').single()
  if (error || !report) return { error: 'Não foi possível abrir o balanço.' }

  const units = await getReportableUnits(s.orgId)
  await db.from('annual_report_units').insert(units.map(u => ({
    report_id: report.id, organization_id: s.orgId,
    school_id: u.type === 'school' ? u.id : null,
    ministry_id: u.type === 'ministry' ? u.id : null,
  })))
  await db.from('annual_report_sections').insert(FIXED_SECTIONS.map((f, i) => ({
    report_id: report.id, organization_id: s.orgId, key: f.key, title: f.title, kind: f.kind, position: (i + 1) * 10,
  })))

  const { notified, withoutLeader } = await notifyUnitLeaders({ slug, report: report as never, units, reminder: false })
  done(slug)
  return {
    ok: true,
    message: `Balanço de ${year} aberto. ${notified} unidade(s) avisada(s).`
      + (withoutLeader.length ? ` ${withoutLeader.length} sem líder cadastrado (marcadas em "Ver unidades") — a gestão preenche por elas ou atribui um líder.` : ''),
  }
}

/** Prazo, período e perguntas extras enquanto o fechamento está aberto. */
export async function updateAnnualReport(slug: string, _prev: ReportActionState, fd: FormData): Promise<ReportActionState> {
  const s = await session(slug)
  if (!s) return { error: 'Sessão expirada. Entre de novo.' }
  if (!s.isManagement) return { error: 'Só a gestão da base altera o balanço.' }
  const periodStart = str(fd, 'period_start')
  const periodEnd = str(fd, 'period_end')
  const deadline = str(fd, 'deadline')
  if (!isoDate(periodStart) || !isoDate(periodEnd) || periodEnd < periodStart) return { error: 'Período inválido.' }
  if (!isoDate(deadline)) return { error: 'Prazo inválido.' }
  const questions = parseQuestions(str(fd, 'questions'))
  if (!questions) return { error: 'Perguntas inválidas.' }
  const { error } = await createAdminClient().from('annual_reports')
    .update({ period_start: periodStart, period_end: periodEnd, deadline, extra_questions: questions })
    .eq('id', str(fd, 'report_id')).eq('organization_id', s.orgId)
  if (error) return { error: 'Não foi possível salvar.' }
  done(slug)
  return { ok: true, message: 'Salvo.' }
}

export async function setAnnualReportStatus(slug: string, fd: FormData): Promise<void> {
  const s = await session(slug)
  if (!s?.isManagement) return
  const close = str(fd, 'status') === 'encerrado'
  await createAdminClient().from('annual_reports').update(close
    ? { status: 'encerrado', closed_at: new Date().toISOString(), closed_by: s.user.id }
    : { status: 'aberto', closed_at: null, closed_by: null })
    .eq('id', str(fd, 'report_id')).eq('organization_id', s.orgId)
  done(slug)
}

/** "Cobrar pendentes": e-mail + push aos líderes que ainda não confirmaram. */
export async function remindPendingUnits(slug: string, _prev: ReportActionState, fd: FormData): Promise<ReportActionState> {
  const s = await session(slug)
  if (!s) return { error: 'Sessão expirada. Entre de novo.' }
  if (!s.isManagement) return { error: 'Só a gestão cobra os líderes.' }
  const db = createAdminClient()
  const { data: report } = await db.from('annual_reports').select('id, organization_id, year, period_start, period_end, deadline, status, extra_questions, opened_at, closed_at')
    .eq('id', str(fd, 'report_id')).eq('organization_id', s.orgId).maybeSingle()
  if (!report || report.status !== 'aberto') return { error: 'O balanço não está aberto.' }

  const pending = (await getUnitReports(report.id)).filter(u => u.status !== 'confirmado')
  const all = await getReportableUnits(s.orgId)
  const units = all.filter(u => pending.some(p => (u.type === 'school' ? p.school_id : p.ministry_id) === u.id))
  if (!units.length) return { ok: true, message: 'Todas as unidades já confirmaram.' }
  const { notified, withoutLeader } = await notifyUnitLeaders({ slug, report: report as never, units, reminder: true })
  await db.from('annual_report_units').update({ last_reminder_at: new Date().toISOString() })
    .in('id', pending.map(p => p.id))
  return {
    ok: true,
    message: `${notified} unidade(s) cobrada(s).` + (withoutLeader.length ? ` ${withoutLeader.length} sem líder cadastrado.` : ''),
  }
}

// ── Seções e dados da página do balanço (gestão) ─────────────────────────

async function reportOfOrg(orgId: string, reportId: string) {
  const { data } = await createAdminClient().from('annual_reports').select('id').eq('id', reportId).eq('organization_id', orgId).maybeSingle()
  return data
}

export async function addReportSection(slug: string, _prev: ReportActionState, fd: FormData): Promise<ReportActionState> {
  const s = await session(slug)
  if (!s?.isManagement) return { error: 'Só a gestão edita o balanço.' }
  const reportId = str(fd, 'report_id')
  if (!(await reportOfOrg(s.orgId, reportId))) return { error: 'Balanço não encontrado.' }
  const title = str(fd, 'title')
  const kind = str(fd, 'kind') as SectionKind
  if (!title) return { error: 'Dê um título para a seção.' }
  if (!['numeros', 'lista', 'texto'].includes(kind)) return { error: 'Escolha o tipo da seção.' }
  const db = createAdminClient()
  const { data: last } = await db.from('annual_report_sections').select('position').eq('report_id', reportId).order('position', { ascending: false }).limit(1).maybeSingle()
  const { error } = await db.from('annual_report_sections').insert({
    report_id: reportId, organization_id: s.orgId, title, kind, position: ((last?.position as number | undefined) ?? 0) + 10, created_by: s.user.id,
  })
  if (error) return { error: 'Não foi possível criar a seção.' }
  done(slug)
  return { ok: true }
}

export async function renameReportSection(slug: string, _prev: ReportActionState, fd: FormData): Promise<ReportActionState> {
  const s = await session(slug)
  if (!s?.isManagement) return { error: 'Só a gestão edita o balanço.' }
  const title = str(fd, 'title')
  if (!title) return { error: 'O título não pode ficar vazio.' }
  const { error } = await createAdminClient().from('annual_report_sections').update({ title })
    .eq('id', str(fd, 'section_id')).eq('organization_id', s.orgId)
  if (error) return { error: 'Não foi possível salvar.' }
  done(slug)
  return { ok: true }
}

/** Ocultar/mostrar, subir/descer e excluir (só seção criada pela base). */
export async function changeReportSection(slug: string, fd: FormData): Promise<void> {
  const s = await session(slug)
  if (!s?.isManagement) return
  const db = createAdminClient()
  const id = str(fd, 'section_id')
  const op = str(fd, 'op')
  const { data: sec } = await db.from('annual_report_sections').select('id, report_id, key, position, hidden').eq('id', id).eq('organization_id', s.orgId).maybeSingle()
  if (!sec) return
  if (op === 'toggle') {
    await db.from('annual_report_sections').update({ hidden: !sec.hidden }).eq('id', id)
  } else if (op === 'delete' && !sec.key) {
    await db.from('annual_report_sections').delete().eq('id', id)
  } else if (op === 'up' || op === 'down') {
    const { data: all } = await db.from('annual_report_sections').select('id, position').eq('report_id', sec.report_id).order('position')
    const list = (all ?? []) as Array<{ id: string; position: number }>
    const i = list.findIndex(x => x.id === id)
    const j = op === 'up' ? i - 1 : i + 1
    if (i >= 0 && j >= 0 && j < list.length) {
      // Renumera em passos de 10 e troca os dois.
      const ordered = list.map(x => x.id)
      ;[ordered[i], ordered[j]] = [ordered[j], ordered[i]]
      await Promise.all(ordered.map((sid, k) => db.from('annual_report_sections').update({ position: (k + 1) * 10 }).eq('id', sid)))
    }
  }
  done(slug)
}

export async function addReportItem(slug: string, _prev: ReportActionState, fd: FormData): Promise<ReportActionState> {
  const s = await session(slug)
  if (!s?.isManagement) return { error: 'Só a gestão edita o balanço.' }
  const sectionId = str(fd, 'section_id')
  const db = createAdminClient()
  const { data: sec } = await db.from('annual_report_sections').select('id').eq('id', sectionId).eq('organization_id', s.orgId).maybeSingle()
  if (!sec) return { error: 'Seção não encontrada.' }
  const label = str(fd, 'label')
  if (!label) return { error: 'Escreva o texto do dado.' }
  const rawValue = str(fd, 'value')
  const value = rawValue === '' ? null : Number(rawValue.replace(/\./g, '').replace(',', '.'))
  if (value !== null && !Number.isFinite(value)) return { error: 'O número tem que ser só número (ex.: 207).' }
  const { data: last } = await db.from('annual_report_items').select('position').eq('section_id', sectionId).order('position', { ascending: false }).limit(1).maybeSingle()
  const { error } = await db.from('annual_report_items').insert({
    section_id: sectionId, organization_id: s.orgId, label, value,
    value_suffix: str(fd, 'value_suffix').slice(0, 10) || null,
    detail: str(fd, 'detail') || null,
    position: ((last?.position as number | undefined) ?? 0) + 10,
    created_by: s.user.id,
  })
  if (error) return { error: 'Não foi possível adicionar.' }
  done(slug)
  return { ok: true }
}

export async function deleteReportItem(slug: string, fd: FormData): Promise<void> {
  const s = await session(slug)
  if (!s?.isManagement) return
  await createAdminClient().from('annual_report_items').delete().eq('id', str(fd, 'item_id')).eq('organization_id', s.orgId)
  done(slug)
}
