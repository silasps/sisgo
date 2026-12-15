import { createAdminClient } from '@/lib/supabase/admin'
import {
  getActivities, getClassCounts, getUnitReports,
  type AnnualReport, type ClassCount, type ExtraQuestion, type Period, type UnitActivity, type UnitType,
} from './data'
import { CONTINENT_ORDER, continentOf, countryName, stateName, type ContinentKey } from './geo'

/**
 * Números e listas calculados do balanço (seções fixas), para a página
 * /balanco e para a impressão. Respeita o período e, se houver, a unidade
 * escolhida no filtro.
 */

export type UnitFilter = { type: UnitType; id: string } | null

export type ImpactEntry = { title: string; place: string; people: number | null; unitName: string | null }
export type UnitBlock = {
  key: string
  name: string
  peopleServed: number | null
  activitiesOffered: string | null
  events: Array<{ title: string; people: number | null; notes: string | null; place: string }>
}

export type Consolidated = {
  period: Period
  students: { escolas: number; seminarios: number; eventos: number; classes: ClassCount[] }
  impacts: ImpactEntry[]
  peopleReachedTotal: number
  brazil: { impactos: string[]; praticos: string[] }
  world: Array<{ continent: ContinentKey; countries: string[] }>
  countryCount: number
  units: UnitBlock[]
  highlights: Array<{ unitName: string; text: string }>
  answers: Array<{ question: ExtraQuestion; rows: Array<{ unitName: string; value: string }>; total: number | null }>
  progress: { confirmed: number; total: number }
}

const SCHOOL_GROUP: Record<string, 'escolas' | 'seminarios' | 'eventos'> = {
  eted: 'escolas', segundo_nivel: 'escolas', seminario: 'seminarios', evento: 'eventos',
}

function placeOf(a: Pick<UnitActivity, 'city' | 'state' | 'country'>): string {
  if (a.country !== 'BR') return [a.city, countryName(a.country)].filter(Boolean).join(', ')
  if (a.city) return a.state ? `${a.city}/${a.state}` : a.city
  return a.state ? stateName(a.state) : ''
}

/** Rótulo do local do prático na lista "Escolas, equipes e igrejas". */
function praticoLabel(a: UnitActivity): string {
  if (a.city) return a.state ? `${a.city} (${a.state})` : a.city
  if (a.state) return stateName(a.state)
  return a.title
}

function uniq(list: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const v of list) {
    const k = v.trim().toLocaleLowerCase('pt-BR')
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(v.trim())
  }
  return out
}

export async function consolidate(orgId: string, period: Period, report: AnnualReport | null, unit: UnitFilter): Promise<Consolidated> {
  const db = createAdminClient()
  const [activities, classes, schoolsRes, ministriesRes, unitRows] = await Promise.all([
    getActivities(orgId, period, unit),
    unit?.type === 'ministry' ? Promise.resolve([] as ClassCount[]) : getClassCounts(orgId, period, unit?.type === 'school' ? unit.id : null),
    db.from('schools').select('id, name').eq('organization_id', orgId),
    db.from('ministries').select('id, name').eq('organization_id', orgId),
    report ? getUnitReports(report.id) : Promise.resolve([]),
  ])
  const schoolName = new Map(((schoolsRes.data ?? []) as Array<{ id: string; name: string }>).map(s => [s.id, s.name]))
  const ministryName = new Map(((ministriesRes.data ?? []) as Array<{ id: string; name: string }>).map(m => [m.id, m.name]))
  const unitNameOf = (a: { school_id: string | null; ministry_id: string | null }) =>
    a.school_id ? schoolName.get(a.school_id) ?? null : a.ministry_id ? ministryName.get(a.ministry_id) ?? null : null

  // Alunos por grupo de escola (informado pelo líder ?? matrículas).
  const students = { escolas: 0, seminarios: 0, eventos: 0, classes }
  for (const c of classes) {
    const g = SCHOOL_GROUP[c.schoolType]
    if (g) students[g] += c.total
  }

  const impacts = activities.filter(a => a.kind === 'impacto')
    .map(a => ({ title: a.title, place: placeOf(a), people: a.people_reached, unitName: unitNameOf(a) }))
    .sort((a, b) => (b.people ?? -1) - (a.people ?? -1))
  const peopleReachedTotal = activities.reduce((n, a) => n + (a.people_reached ?? 0), 0)

  const inBrazil = activities.filter(a => a.country === 'BR')
  const brazil = {
    impactos: uniq(inBrazil.filter(a => a.kind === 'impacto').map(a => a.city && !a.title.toLocaleLowerCase('pt-BR').includes(a.city.toLocaleLowerCase('pt-BR')) ? `${a.title} em ${a.city}` : a.title)),
    praticos: uniq(inBrazil.filter(a => a.kind === 'pratico').map(praticoLabel)),
  }

  const abroad = uniq(activities.filter(a => a.country !== 'BR').map(a => a.country))
  const world = CONTINENT_ORDER
    .map(continent => ({
      continent,
      countries: abroad.filter(iso => continentOf(iso) === continent).map(countryName).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    }))
    .filter(g => g.countries.length > 0)

  // Ministérios e projetos: o que cada unidade informou + eventos com público.
  const matchesUnit = (r: { school_id: string | null; ministry_id: string | null }) =>
    !unit || (unit.type === 'school' ? r.school_id === unit.id : r.ministry_id === unit.id)
  const blocks = new Map<string, UnitBlock>()
  const blockFor = (r: { school_id: string | null; ministry_id: string | null }) => {
    const key = r.school_id ? `s:${r.school_id}` : r.ministry_id ? `m:${r.ministry_id}` : 'base'
    let b = blocks.get(key)
    if (!b) {
      b = { key, name: unitNameOf(r) ?? 'Base', peopleServed: null, activitiesOffered: null, events: [] }
      blocks.set(key, b)
    }
    return b
  }
  for (const r of unitRows.filter(matchesUnit)) {
    if (r.people_served == null && !r.activities_offered) continue
    const b = blockFor(r)
    b.peopleServed = r.people_served
    b.activitiesOffered = r.activities_offered
  }
  for (const a of activities.filter(x => x.kind === 'evento')) {
    blockFor(a).events.push({ title: a.title, people: a.people_reached, notes: a.notes, place: placeOf(a) })
  }
  const units = [...blocks.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))

  const highlights = unitRows.filter(matchesUnit).filter(r => r.highlights?.trim())
    .map(r => ({ unitName: unitNameOf(r) ?? '—', text: r.highlights!.trim() }))
    .sort((a, b) => a.unitName.localeCompare(b.unitName, 'pt-BR'))

  const answers = (report?.extra_questions ?? []).map(question => {
    const rows = unitRows.filter(matchesUnit)
      .map(r => ({ unitName: unitNameOf(r) ?? '—', raw: r.answers?.[question.id] }))
      .filter(r => r.raw !== null && r.raw !== undefined && String(r.raw).trim() !== '')
      .map(r => ({ unitName: r.unitName, value: question.type === 'numero' ? Number(r.raw).toLocaleString('pt-BR') : String(r.raw) }))
      .sort((a, b) => a.unitName.localeCompare(b.unitName, 'pt-BR'))
    const total = question.type === 'numero'
      ? unitRows.filter(matchesUnit).reduce((n, r) => n + (Number(r.answers?.[question.id]) || 0), 0)
      : null
    return { question, rows, total }
  })

  const scoped = unitRows.filter(matchesUnit)
  return {
    period, students, impacts, peopleReachedTotal, brazil, world, countryCount: abroad.length,
    units, highlights, answers,
    progress: { confirmed: scoped.filter(r => r.status === 'confirmado').length, total: scoped.length },
  }
}
