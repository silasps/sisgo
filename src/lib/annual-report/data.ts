import { createAdminClient } from '@/lib/supabase/admin'
import { todayIso } from '@/lib/staff/leavePolicy'

/**
 * Balanço de fim de ano (migration 179). Decisões do usuário (2026-12-15):
 * cada líder preenche o da sua unidade; registros durante o ano
 * (unit_activities, com data) + fechamento anual com prazo e cobrança;
 * seções fixas que o sistema soma + perguntas extras; página com totais,
 * filtros e PDF, onde a base cria seções e dados novos.
 */

export type UnitType = 'school' | 'ministry'
export type UnitRef = { type: UnitType; id: string; name: string }
export type Period = { start: string; end: string }

export type ActivityKind = 'pratico' | 'impacto' | 'evento'
export const ACTIVITY_KINDS: ActivityKind[] = ['pratico', 'impacto', 'evento']
export const ACTIVITY_KIND_LABELS: Record<ActivityKind, string> = {
  pratico: 'Prático (escola, equipe ou igreja)',
  impacto: 'Impacto evangelístico',
  evento: 'Evento com público',
}
export const ACTIVITY_KIND_SHORT: Record<ActivityKind, string> = {
  pratico: 'Prático',
  impacto: 'Impacto',
  evento: 'Evento',
}

export type UnitActivity = {
  id: string
  organization_id: string
  school_id: string | null
  ministry_id: string | null
  class_id: string | null
  kind: ActivityKind
  title: string
  city: string | null
  state: string | null
  country: string
  starts_on: string
  ends_on: string | null
  people_reached: number | null
  team_size: number | null
  notes: string | null
  created_at: string
}

export type ExtraQuestion = { id: string; label: string; type: 'texto' | 'numero'; scope: 'todas' | 'escolas' | 'ministerios' }

export type AnnualReport = {
  id: string
  organization_id: string
  year: number
  period_start: string
  period_end: string
  deadline: string
  status: 'aberto' | 'encerrado'
  extra_questions: ExtraQuestion[]
  opened_at: string
  closed_at: string | null
}

export type AnnualReportUnit = {
  id: string
  report_id: string
  school_id: string | null
  ministry_id: string | null
  status: 'pendente' | 'rascunho' | 'confirmado'
  people_served: number | null
  activities_offered: string | null
  highlights: string | null
  answers: Record<string, string | number | null>
  confirmed_at: string | null
  confirmed_by: string | null
  last_reminder_at: string | null
  updated_at: string
}

export type SectionKind = 'numeros' | 'lista' | 'texto'
export type FixedSectionKey = 'alunos' | 'brasil' | 'mundo' | 'ministerios' | 'pioneiras' | 'futuros' | 'novidades' | 'perguntas'

/** Seções criadas ao abrir o fechamento (o conteúdo é calculado; título editável). */
export const FIXED_SECTIONS: Array<{ key: FixedSectionKey; title: string; kind: SectionKind }> = [
  { key: 'alunos', title: 'Quem passou pela nossa base', kind: 'numeros' },
  { key: 'brasil', title: 'Locais no Brasil', kind: 'lista' },
  { key: 'mundo', title: 'Presença no mundo', kind: 'lista' },
  { key: 'ministerios', title: 'Ministérios e projetos', kind: 'numeros' },
  { key: 'pioneiras', title: 'Bases pioneiras', kind: 'lista' },
  { key: 'futuros', title: 'Futuros projetos pioneiros', kind: 'lista' },
  { key: 'novidades', title: 'Novidades do ano', kind: 'numeros' },
  { key: 'perguntas', title: 'Respostas às perguntas da base', kind: 'texto' },
]

export const SECTION_KIND_LABELS: Record<SectionKind, string> = {
  numeros: 'Números em destaque',
  lista: 'Lista',
  texto: 'Texto',
}

export type ReportSection = {
  id: string
  report_id: string
  key: FixedSectionKey | null
  title: string
  kind: SectionKind
  position: number
  hidden: boolean
}

export type ReportItem = {
  id: string
  section_id: string
  label: string
  value: number | null
  value_suffix: string | null
  detail: string | null
  position: number
}

export function yearPeriod(year: number): Period {
  return { start: `${year}-01-01`, end: `${year}-12-31` }
}

export function currentYear(): number {
  return Number(todayIso().slice(0, 4))
}

export function fmtDate(d: string | null | undefined): string {
  if (!d) return ''
  return new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function fmtDayMonth(d: string | null | undefined): string {
  if (!d) return ''
  return new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}

/** Lê "de"/"ate" da URL; sem eles, o período do fechamento do ano ou o ano civil. */
export function resolvePeriod(params: { de?: string; ate?: string }, report: AnnualReport | null, year: number): Period {
  const iso = /^\d{4}-\d{2}-\d{2}$/
  const base = report ? { start: report.period_start, end: report.period_end } : yearPeriod(year)
  const start = params.de && iso.test(params.de) ? params.de : base.start
  const end = params.ate && iso.test(params.ate) ? params.ate : base.end
  return end >= start ? { start, end } : base
}

export function questionsForUnit(report: AnnualReport, type: UnitType): ExtraQuestion[] {
  return (report.extra_questions ?? []).filter(q =>
    q.scope === 'todas' || (q.scope === 'escolas' && type === 'school') || (q.scope === 'ministerios' && type === 'ministry'))
}

const REPORT_COLS = 'id, organization_id, year, period_start, period_end, deadline, status, extra_questions, opened_at, closed_at'
const UNIT_COLS = 'id, report_id, school_id, ministry_id, status, people_served, activities_offered, highlights, answers, confirmed_at, confirmed_by, last_reminder_at, updated_at'
const ACTIVITY_COLS = 'id, organization_id, school_id, ministry_id, class_id, kind, title, city, state, country, starts_on, ends_on, people_reached, team_size, notes, created_at'

export async function getReportByYear(orgId: string, year: number): Promise<AnnualReport | null> {
  const { data } = await createAdminClient().from('annual_reports').select(REPORT_COLS)
    .eq('organization_id', orgId).eq('year', year).maybeSingle()
  return (data as AnnualReport | null) ?? null
}

/** Fechamento aberto mais recente (o que os líderes estão preenchendo). */
export async function getOpenReport(orgId: string): Promise<AnnualReport | null> {
  const { data } = await createAdminClient().from('annual_reports').select(REPORT_COLS)
    .eq('organization_id', orgId).eq('status', 'aberto').order('year', { ascending: false }).limit(1).maybeSingle()
  return (data as AnnualReport | null) ?? null
}

export async function getReportYears(orgId: string): Promise<number[]> {
  const { data } = await createAdminClient().from('annual_reports').select('year')
    .eq('organization_id', orgId).order('year', { ascending: false })
  return ((data ?? []) as Array<{ year: number }>).map(r => r.year)
}

/** Registros que cruzam o período (de uma unidade, ou de todas). */
export async function getActivities(orgId: string, period: Period, unit?: { type: UnitType; id: string } | null): Promise<UnitActivity[]> {
  let q = createAdminClient().from('unit_activities').select(ACTIVITY_COLS)
    .eq('organization_id', orgId)
    .lte('starts_on', period.end)
    .or(`ends_on.gte.${period.start},and(ends_on.is.null,starts_on.gte.${period.start})`)
    .order('starts_on', { ascending: false })
  if (unit?.type === 'school') q = q.eq('school_id', unit.id)
  if (unit?.type === 'ministry') q = q.eq('ministry_id', unit.id)
  const { data } = await q
  return (data ?? []) as UnitActivity[]
}

export type ClassCount = {
  id: string
  name: string
  schoolId: string
  schoolName: string
  schoolType: string
  startsAt: string | null
  endsAt: string | null
  active: boolean
  enrolled: number
  reported: number | null
  /** O que entra na conta: o informado pelo líder ou as matrículas. */
  total: number
}

/** Turmas que cruzam o período, com nº de matrículas e o informado pelo líder. */
export async function getClassCounts(orgId: string, period: Period, schoolId?: string | null): Promise<ClassCount[]> {
  const db = createAdminClient()
  let q = db.from('school_classes')
    .select('id, name, school_id, starts_at, ends_at, active, reported_student_count, schools!inner(name, school_type, organization_id)')
    .eq('schools.organization_id', orgId)
    .lte('starts_at', period.end)
    .or(`ends_at.gte.${period.start},ends_at.is.null`)
    .order('starts_at', { ascending: false })
  if (schoolId) q = q.eq('school_id', schoolId)
  const { data } = await q
  type Row = { id: string; name: string; school_id: string; starts_at: string | null; ends_at: string | null; active: boolean; reported_student_count: number | null; schools: { name: string; school_type: string } | null }
  const rows = (data ?? []) as unknown as Row[]
  const counts = new Map<string, number>()
  if (rows.length) {
    const { data: cs } = await db.from('class_students').select('class_id').in('class_id', rows.map(r => r.id))
    for (const r of (cs ?? []) as Array<{ class_id: string }>) counts.set(r.class_id, (counts.get(r.class_id) ?? 0) + 1)
  }
  return rows.map(r => {
    const enrolled = counts.get(r.id) ?? 0
    return {
      id: r.id, name: r.name, schoolId: r.school_id,
      schoolName: r.schools?.name ?? '', schoolType: r.schools?.school_type ?? '',
      startsAt: r.starts_at, endsAt: r.ends_at, active: r.active,
      enrolled, reported: r.reported_student_count,
      total: r.reported_student_count ?? enrolled,
    }
  })
}

export async function getUnitReport(reportId: string, unit: { type: UnitType; id: string }): Promise<AnnualReportUnit | null> {
  const { data } = await createAdminClient().from('annual_report_units').select(UNIT_COLS)
    .eq('report_id', reportId).eq(unit.type === 'school' ? 'school_id' : 'ministry_id', unit.id).maybeSingle()
  return (data as AnnualReportUnit | null) ?? null
}

export async function getUnitReports(reportId: string): Promise<AnnualReportUnit[]> {
  const { data } = await createAdminClient().from('annual_report_units').select(UNIT_COLS).eq('report_id', reportId)
  return (data ?? []) as AnnualReportUnit[]
}

/** Unidade criada depois da abertura também entra no fechamento. */
export async function ensureUnitReport(report: AnnualReport, unit: { type: UnitType; id: string }): Promise<AnnualReportUnit | null> {
  const existing = await getUnitReport(report.id, unit)
  if (existing || report.status !== 'aberto') return existing
  await createAdminClient().from('annual_report_units').insert({
    report_id: report.id,
    organization_id: report.organization_id,
    school_id: unit.type === 'school' ? unit.id : null,
    ministry_id: unit.type === 'ministry' ? unit.id : null,
  })
  return getUnitReport(report.id, unit)
}

/**
 * Unidades que fazem balanço: escolas ativas e ministérios ativos — menos o
 * ministério vinculado a uma escola (linked_ministry_id), que é o mesmo time
 * e responde pela escola.
 */
export async function getReportableUnits(orgId: string): Promise<UnitRef[]> {
  const db = createAdminClient()
  const [{ data: schools }, { data: ministries }] = await Promise.all([
    db.from('schools').select('id, name, linked_ministry_id').eq('organization_id', orgId).eq('active', true).order('name'),
    db.from('ministries').select('id, name').eq('organization_id', orgId).eq('active', true).order('name'),
  ])
  const linked = new Set(((schools ?? []) as Array<{ linked_ministry_id: string | null }>).map(s => s.linked_ministry_id).filter(Boolean))
  return [
    ...((schools ?? []) as Array<{ id: string; name: string }>).map(s => ({ type: 'school' as const, id: s.id, name: s.name })),
    ...((ministries ?? []) as Array<{ id: string; name: string }>).filter(m => !linked.has(m.id)).map(m => ({ type: 'ministry' as const, id: m.id, name: m.name })),
  ]
}

/** Ministério vinculado a uma escola: o balanço é feito na escola. */
export async function getSchoolForLinkedMinistry(orgId: string, ministryId: string): Promise<{ id: string; name: string } | null> {
  const { data } = await createAdminClient().from('schools').select('id, name')
    .eq('organization_id', orgId).eq('linked_ministry_id', ministryId).maybeSingle()
  return (data as { id: string; name: string } | null) ?? null
}

export async function getSections(reportId: string): Promise<{ sections: ReportSection[]; items: ReportItem[] }> {
  const db = createAdminClient()
  const { data: sections } = await db.from('annual_report_sections')
    .select('id, report_id, key, title, kind, position, hidden').eq('report_id', reportId).order('position')
  const ids = ((sections ?? []) as ReportSection[]).map(s => s.id)
  const { data: items } = ids.length
    ? await db.from('annual_report_items').select('id, section_id, label, value, value_suffix, detail, position').in('section_id', ids).order('position').order('created_at')
    : { data: [] }
  return {
    sections: (sections ?? []) as ReportSection[],
    items: ((items ?? []) as Array<ReportItem & { value: number | string | null }>).map(i => ({ ...i, value: i.value === null ? null : Number(i.value) })),
  }
}

/**
 * Unidades com líder cadastrado (quem recebe o aviso do balanço): escola com
 * school_leaders ou cujo ministério vinculado tem líder; ministério com
 * ministry_leaders ou com escola vinculada que tem líder.
 */
export async function getUnitsWithLeader(orgId: string): Promise<Set<string>> {
  const db = createAdminClient()
  const [{ data: sl }, { data: ml }, { data: schools }] = await Promise.all([
    db.from('school_leaders').select('school_id').eq('organization_id', orgId),
    db.from('ministry_leaders').select('ministry_id').eq('organization_id', orgId),
    db.from('schools').select('id, linked_ministry_id').eq('organization_id', orgId).not('linked_ministry_id', 'is', null),
  ])
  const schoolLed = new Set(((sl ?? []) as Array<{ school_id: string }>).map(r => r.school_id))
  const ministryLed = new Set(((ml ?? []) as Array<{ ministry_id: string }>).map(r => r.ministry_id))
  const out = new Set<string>([...[...schoolLed].map(id => `school:${id}`), ...[...ministryLed].map(id => `ministry:${id}`)])
  for (const s of (schools ?? []) as Array<{ id: string; linked_ministry_id: string }>) {
    if (ministryLed.has(s.linked_ministry_id)) out.add(`school:${s.id}`)
    if (schoolLed.has(s.id)) out.add(`ministry:${s.linked_ministry_id}`)
  }
  return out
}
