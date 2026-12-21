import type { createAdminClient } from '@/lib/supabase/admin'
import { isManagementRole } from '@/lib/auth/permissions'
import { getMySchools, type UnitAccessContext } from '@/lib/auth/unit-access'
import { todayIso } from '@/lib/staff/leavePolicy'

type AdminClient = ReturnType<typeof createAdminClient>

/** Janela em que um evento aparece na lista de check-in (dias antes do início / depois do fim). */
const DAYS_BEFORE = 30
const DAYS_AFTER = 2

export type CheckinClass = {
  id: string
  name: string
  school_id: string
  school_name: string
  starts_at: string | null
  ends_at: string | null
  location: string | null
}

function shiftIso(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Turmas de evento da base que estão perto de acontecer ou acontecendo (sem checar permissão). */
export async function eventClassesInWindow(db: AdminClient, orgId: string): Promise<CheckinClass[]> {
  const today = todayIso()
  const { data } = await db.from('school_classes')
    .select('id, name, school_id, starts_at, ends_at, location, schools!inner(name, organization_id, school_type)')
    .eq('schools.organization_id', orgId)
    .eq('schools.school_type', 'evento')
    .eq('active', true)
    .or(`ends_at.is.null,ends_at.gte.${shiftIso(today, -DAYS_AFTER)}`)
    .order('starts_at', { ascending: true })
  const latestStart = shiftIso(today, DAYS_BEFORE)
  return ((data ?? []) as unknown as (Omit<CheckinClass, 'school_name'> & { schools: { name: string } })[])
    .filter(c => !c.starts_at || c.starts_at.slice(0, 10) <= latestStart)
    .map(c => ({ id: c.id, name: c.name, school_id: c.school_id, school_name: c.schools.name, starts_at: c.starts_at, ends_at: c.ends_at, location: c.location }))
}

/**
 * Quem pode ler ingressos de uma turma de evento: gestão da base, líder e
 * equipe da escola (getMySchools) e os credenciadores marcados na turma
 * (class_checkin_staff), que podem não ter nenhum outro vínculo.
 */
export async function canCheckInClass(db: AdminClient, ctx: UnitAccessContext, classId: string): Promise<boolean> {
  const { data: turma } = await db.from('school_classes')
    .select('id, school_id, schools!inner(organization_id, school_type)')
    .eq('id', classId).maybeSingle()
  const school = turma?.schools as unknown as { organization_id: string; school_type: string } | undefined
  if (!turma || !school || school.organization_id !== ctx.orgId || school.school_type !== 'evento') return false
  if (isManagementRole(ctx.role)) return true
  const mySchools = await getMySchools(ctx)
  if (mySchools.some(s => s.id === turma.school_id)) return true
  const { data: staff } = await db.from('class_checkin_staff').select('id').eq('class_id', classId).eq('user_id', ctx.userId).maybeSingle()
  return !!staff
}

/** Eventos (na janela) em que a pessoa pode fazer check-in — alimenta o menu e a tela /checkin. */
export async function listCheckinClasses(
  db: AdminClient,
  ctx: UnitAccessContext,
  mySchoolIds?: string[],
): Promise<CheckinClass[]> {
  const classes = await eventClassesInWindow(db, ctx.orgId)
  if (classes.length === 0) return []
  if (isManagementRole(ctx.role)) return classes
  const schoolIds = new Set(mySchoolIds ?? (await getMySchools(ctx)).map(s => s.id))
  const { data: staffRows } = await db.from('class_checkin_staff').select('class_id').eq('user_id', ctx.userId).in('class_id', classes.map(c => c.id))
  const staffClassIds = new Set((staffRows ?? []).map(r => r.class_id))
  return classes.filter(c => schoolIds.has(c.school_id) || staffClassIds.has(c.id))
}
