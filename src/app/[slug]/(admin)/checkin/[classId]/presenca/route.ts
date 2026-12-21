import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canCheckInClass } from '@/lib/events/checkinAccess'

const ROLE_LABEL: Record<string, string> = { responsavel: 'Responsável', conjuge: 'Cônjuge', filho: 'Filho(a)', dependente: 'Dependente' }

function csvCell(value: string): string {
  return /[";\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

// Lista de presença do evento: uma linha por ingresso, com cada check-in.
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; classId: string }> }) {
  const { slug, classId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Não autorizado', { status: 401 })
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) return new Response('Não encontrado', { status: 404 })
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!(await canCheckInClass(db, { userId: user.id, orgId: org.id, role, preview }, classId))) {
    return new Response('Não autorizado', { status: 403 })
  }

  const [{ data: tickets }, { data: checkins }] = await Promise.all([
    db.from('event_tickets').select('id, holder_name, revoked_at, school_applications(group_id, group_role, form_data)').eq('class_id', classId).order('holder_name'),
    db.from('event_checkins').select('ticket_id, day, checked_in_at, checked_in_by_name').eq('class_id', classId).order('checked_in_at'),
  ])
  const byTicket = new Map<string, string[]>()
  for (const c of checkins ?? []) {
    const when = new Date(c.checked_in_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    const list = byTicket.get(c.ticket_id) ?? []
    list.push(`${when}${c.checked_in_by_name ? ` (${c.checked_in_by_name})` : ''}`)
    byTicket.set(c.ticket_id, list)
  }
  const rows = [['Nome', 'Família', 'Acomodação', 'Situação', 'Check-ins'].join(';')]
  for (const t of (tickets ?? []) as unknown as { id: string; holder_name: string; revoked_at: string | null; school_applications: { group_id: string | null; group_role: string | null; form_data: Record<string, unknown> | null } | null }[]) {
    const app = t.school_applications
    const s4 = (app?.form_data?.s4 as Record<string, string> | undefined) ?? {}
    const list = byTicket.get(t.id) ?? []
    rows.push([
      t.holder_name,
      app?.group_id ? (ROLE_LABEL[app.group_role ?? ''] ?? 'Familiar') : '',
      s4.categoria_hospedagem ?? '',
      t.revoked_at ? 'Cancelado' : list.length ? 'Chegou' : 'Não chegou',
      list.join(' | '),
    ].map(csvCell).join(';'))
  }
  return new Response('\uFEFF' + rows.join('\n'), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="presenca-evento-${classId.slice(0, 8)}.csv"`,
    },
  })
}
