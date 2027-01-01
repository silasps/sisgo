import { previewViewerId } from '@/lib/role-preview'
import type { createAdminClient } from '@/lib/supabase/admin'
import type { createClient } from '@/lib/supabase/server'
import { isManagementRole } from '@/lib/auth/permissions'
import { canCreateSchool } from '@/lib/auth/school-access'
import { getMyMinistries, getMySchools, type UnitAccessContext } from '@/lib/auth/unit-access'

type AdminClient = ReturnType<typeof createAdminClient>
type ServerClient = Awaited<ReturnType<typeof createClient>>

// Evento é área própria (menu Eventos). Ele pode ser organizado por um
// ministério ou pela base, e pode estar ligado a uma escola (e a uma turma
// dela) ou a nada — migration 199. Quem lidera o ministério organizador ou a
// escola ligada gerencia o evento (lib/auth/unit-access.ts).

const NIL = '00000000-0000-0000-0000-000000000000'

export type EventLinkValue = { ministryId: string | null; schoolId: string | null; classId: string | null }

export type EventLinkOptions = {
  ministries: { id: string; name: string }[]
  schools: { id: string; name: string; classes: { id: string; name: string }[] }[]
}

export const NO_EVENT_LINK: EventLinkValue = { ministryId: null, schoolId: null, classId: null }

/** Lê as colunas event_* de uma linha de `schools`. */
export function eventLinkOf(row: { event_ministry_id?: string | null; event_school_id?: string | null; event_class_id?: string | null } | null | undefined): EventLinkValue {
  return { ministryId: row?.event_ministry_id ?? null, schoolId: row?.event_school_id ?? null, classId: row?.event_class_id ?? null }
}

/** Colunas para gravar em `schools`. */
export function eventLinkColumns(v: EventLinkValue) {
  return { event_ministry_id: v.ministryId, event_school_id: v.schoolId, event_class_id: v.schoolId ? v.classId : null }
}

/**
 * Quem cria evento: gestão e quem pode criar escola; quem lidera um
 * ministério (o evento do ministério) ou uma escola (o evento da escola).
 */
export async function canCreateEvent(supabase: ServerClient, ctx: UnitAccessContext): Promise<boolean> {
  if (isManagementRole(ctx.role)) return true
  const [schools, ministries] = await Promise.all([getMySchools(ctx), getMyMinistries(ctx)])
  if (schools.some(s => s.link === 'lider' && !s.isEvent) || ministries.some(m => m.link === 'lider')) return true
  return canCreateSchool(supabase, previewViewerId(ctx.preview, ctx.userId), ctx.orgId, ctx.role)
}

/**
 * Opções de "Quem organiza" e "Ligado a": a gestão vê todos os ministérios e
 * escolas; os demais, só o que lideram (mais o que já está gravado, para não
 * perder o vínculo ao salvar).
 */
export async function eventLinkOptions(db: AdminClient, ctx: UnitAccessContext, current: EventLinkValue = NO_EVENT_LINK): Promise<EventLinkOptions> {
  let ministryIds: string[] | null = null
  let schoolIds: string[] | null = null
  if (!isManagementRole(ctx.role)) {
    const [schools, ministries] = await Promise.all([getMySchools(ctx), getMyMinistries(ctx)])
    ministryIds = ministries.filter(m => m.link === 'lider').map(m => m.id)
    schoolIds = schools.filter(s => s.link === 'lider' && !s.isEvent).map(s => s.id)
  }
  const keepMinistry = current.ministryId ? `,id.eq.${current.ministryId}` : ''
  const keepSchool = current.schoolId ? `,id.eq.${current.schoolId}` : ''

  let mq = db.from('ministries').select('id, name').eq('organization_id', ctx.orgId).or(`active.eq.true${keepMinistry}`).order('name')
  if (ministryIds) mq = mq.in('id', [...ministryIds, current.ministryId ?? NIL])
  let sq = db.from('schools').select('id, name, school_type, school_classes(id, name, active, starts_at)')
    .eq('organization_id', ctx.orgId).or(`active.eq.true${keepSchool}`).order('name')
  if (schoolIds) sq = sq.in('id', [...schoolIds, current.schoolId ?? NIL])
  const [{ data: mRows }, { data: sRows }] = await Promise.all([mq, sq])

  type SRow = { id: string; name: string; school_type: string | null; school_classes: { id: string; name: string; active: boolean; starts_at: string | null }[] }
  return {
    ministries: (mRows ?? []).map(m => ({ id: m.id as string, name: m.name as string })),
    schools: ((sRows ?? []) as unknown as SRow[])
      .filter(s => s.school_type !== 'evento')
      .map(s => ({
        id: s.id,
        name: s.name,
        classes: s.school_classes
          .filter(c => c.active || c.id === current.classId)
          .sort((a, b) => (b.starts_at ?? '').localeCompare(a.starts_at ?? ''))
          .map(c => ({ id: c.id, name: c.name })),
      })),
  }
}

/** Valor do campo "Ligado a" (select único: escola toda ou uma turma). */
export function vinculoValue(v: EventLinkValue): string {
  return v.classId ? `class:${v.classId}` : v.schoolId ? `school:${v.schoolId}` : ''
}

/** Lê os campos do formulário, aceitando só o que está nas opções da pessoa. */
export function parseEventLink(formData: FormData, options: EventLinkOptions): EventLinkValue {
  const organizer = String(formData.get('organizer') ?? '')
  const ministryId = options.ministries.some(m => m.id === organizer) ? organizer : null
  const vinculo = String(formData.get('vinculo') ?? '')
  if (vinculo.startsWith('school:')) {
    const id = vinculo.slice('school:'.length)
    return { ministryId, schoolId: options.schools.some(s => s.id === id) ? id : null, classId: null }
  }
  if (vinculo.startsWith('class:')) {
    const id = vinculo.slice('class:'.length)
    const school = options.schools.find(s => s.classes.some(c => c.id === id))
    return { ministryId, schoolId: school?.id ?? null, classId: school ? id : null }
  }
  return { ministryId, schoolId: null, classId: null }
}

/** "Organizado por Louvor · Ligado a ETED — Turma 2027", por evento (id do registro em schools). */
export async function eventLinkLabels(db: AdminClient, rows: ({ id: string } & Parameters<typeof eventLinkOf>[0])[]): Promise<Map<string, string>> {
  const links = rows.map(r => ({ id: r.id, ...eventLinkOf(r) }))
  const ids = (key: keyof EventLinkValue) => [...new Set(links.map(l => l[key]).filter((v): v is string => !!v))]
  const [ministryIds, schoolIds, classIds] = [ids('ministryId'), ids('schoolId'), ids('classId')]
  const [{ data: ms }, { data: ss }, { data: cs }] = await Promise.all([
    ministryIds.length ? db.from('ministries').select('id, name').in('id', ministryIds) : Promise.resolve({ data: [] }),
    schoolIds.length ? db.from('schools').select('id, name').in('id', schoolIds) : Promise.resolve({ data: [] }),
    classIds.length ? db.from('school_classes').select('id, name').in('id', classIds) : Promise.resolve({ data: [] }),
  ])
  const name = (list: { id: string; name: string }[] | null) => new Map((list ?? []).map(r => [r.id, r.name]))
  const [mName, sName, cName] = [name(ms as { id: string; name: string }[]), name(ss as { id: string; name: string }[]), name(cs as { id: string; name: string }[])]
  const out = new Map<string, string>()
  for (const l of links) {
    const parts: string[] = []
    if (l.ministryId && mName.get(l.ministryId)) parts.push(`Organizado por ${mName.get(l.ministryId)}`)
    if (l.schoolId && sName.get(l.schoolId)) {
      const turma = l.classId ? cName.get(l.classId) : null
      parts.push(`Ligado a ${sName.get(l.schoolId)}${turma ? ` — ${turma}` : ''}`)
    }
    if (parts.length) out.set(l.id, parts.join(' · '))
  }
  return out
}
