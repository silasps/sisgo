import type { createAdminClient } from '@/lib/supabase/admin'
import { isManagementRole } from '@/lib/auth/permissions'
import { getMySchools, type UnitAccessContext } from '@/lib/auth/unit-access'
import { todayIso } from '@/lib/staff/leavePolicy'
import { eventClassesInWindow } from '@/lib/events/checkinAccess'

type AdminClient = ReturnType<typeof createAdminClient>

// Tela "Eventos" (/eventos): atalho para tudo de um evento — painel de
// inscrições, check-in, participantes, formulário — sem passar por
// Escolas → evento → turma. Gestão e equipe da escola do evento veem o
// painel; credenciador (class_checkin_staff) vê só o check-in, como antes.

/** Até quantos dias depois do fim o evento continua na lista (fechar pendências, lista de presença). */
const DAYS_AFTER_END = 7

export type HubEvent = {
  id: string
  name: string
  school_id: string
  school_name: string
  starts_at: string | null
  ends_at: string | null
  location: string | null
  registrations_open: boolean
  /** Gestão ou equipe da escola do evento: painel de inscrições, participantes, configuração. */
  canManage: boolean
}

function shiftIso(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Eventos da base que a pessoa acompanha (ainda não terminados há mais de uma semana). */
export async function listHubEvents(db: AdminClient, ctx: UnitAccessContext, mySchoolIds?: string[]): Promise<HubEvent[]> {
  const { data } = await db.from('school_classes')
    .select('id, name, school_id, starts_at, ends_at, location, registrations_open, schools!inner(name, organization_id, school_type, active)')
    .eq('schools.organization_id', ctx.orgId)
    .eq('schools.school_type', 'evento')
    .eq('schools.active', true)
    .eq('active', true)
    .or(`ends_at.is.null,ends_at.gte.${shiftIso(todayIso(), -DAYS_AFTER_END)}`)
    .order('starts_at', { ascending: true, nullsFirst: false })
  const rows = ((data ?? []) as unknown as {
    id: string; name: string; school_id: string; starts_at: string | null; ends_at: string | null
    location: string | null; registrations_open: boolean | null; schools: { name: string }
  }[]).map(c => ({
    id: c.id, name: c.name, school_id: c.school_id, school_name: c.schools.name,
    starts_at: c.starts_at, ends_at: c.ends_at, location: c.location, registrations_open: !!c.registrations_open,
  }))
  if (rows.length === 0) return []
  if (isManagementRole(ctx.role)) return rows.map(r => ({ ...r, canManage: true }))

  const schoolIds = new Set(mySchoolIds ?? (await getMySchools(ctx)).map(s => s.id))
  const managed = rows.filter(r => schoolIds.has(r.school_id)).map(r => ({ ...r, canManage: true }))

  // Credenciador: só os eventos perto de acontecer em que foi marcado (mesma janela do check-in).
  const inWindow = new Set((await eventClassesInWindow(db, ctx.orgId)).map(c => c.id))
  const candidates = rows.filter(r => !schoolIds.has(r.school_id) && inWindow.has(r.id))
  if (!candidates.length) return managed
  const { data: staffRows } = await db.from('class_checkin_staff').select('class_id')
    .eq('user_id', ctx.userId).in('class_id', candidates.map(c => c.id))
  const staff = new Set((staffRows ?? []).map(r => r.class_id))
  const checkinOnly = candidates.filter(c => staff.has(c.id)).map(c => ({ ...c, canManage: false }))
  return [...managed, ...checkinOnly].sort((a, b) => (a.starts_at ?? '9999').localeCompare(b.starts_at ?? '9999'))
}

/** Onde cada atalho leva. */
export function eventLinks(slug: string, e: Pick<HubEvent, 'id' | 'school_id'>) {
  return {
    painel: `/${slug}/eventos/${e.id}`,
    checkin: `/${slug}/checkin/${e.id}`,
    participantes: `/${slug}/escolas/${e.school_id}/turmas/${e.id}/alunos`,
    ingressos: `/${slug}/escolas/${e.school_id}/turmas/${e.id}#checkin`,
    configurar: `/${slug}/escolas/${e.school_id}/turmas/${e.id}`,
    formulario: `/${slug}/escolas/${e.school_id}/formulario-evento`,
  }
}
