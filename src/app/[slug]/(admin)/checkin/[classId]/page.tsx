import { BackLink } from '@/components/ui/BackLink'
import { notFound } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canLeadSchool } from '@/lib/auth/unit-access'
import { canCheckInClass } from '@/lib/events/checkinAccess'
import { checkinDay, checkinModeFor, eventDatesLabel } from '@/lib/events/tickets'
import type { FormConfig } from '@/lib/school/formConfig'
import { CheckinStation, type RecentCheckin } from './CheckinStation'

type Props = { params: Promise<{ slug: string; classId: string }> }

export default async function CheckinClassPage({ params }: Props) {
  const { slug, classId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) notFound()
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const ctx = { userId: user.id, orgId: org.id, role, preview }
  if (!(await canCheckInClass(db, ctx, classId))) notFound()

  const { data: turma } = await db.from('school_classes')
    .select('id, name, starts_at, ends_at, location, form_config, school_id, schools(name, form_config)')
    .eq('id', classId).single()
  if (!turma) notFound()
  const school = turma.schools as unknown as { name: string; form_config: FormConfig | null }
  const mode = checkinModeFor(school.form_config, turma.form_config as FormConfig | null)
  const day = checkinDay(mode, turma.starts_at)

  const [{ count: total }, { count: checked }, { data: recentRows }, canManage] = await Promise.all([
    db.from('event_tickets').select('id', { count: 'exact', head: true }).eq('class_id', classId).is('revoked_at', null),
    db.from('event_checkins').select('id', { count: 'exact', head: true }).eq('class_id', classId).eq('day', day),
    db.from('event_checkins')
      .select('id, checked_in_at, checked_in_by_name, method, event_tickets(holder_name)')
      .eq('class_id', classId).eq('day', day)
      .order('checked_in_at', { ascending: false }).limit(15),
    canLeadSchool(ctx, turma.school_id),
  ])
  const recent: RecentCheckin[] = ((recentRows ?? []) as unknown as { id: string; checked_in_at: string; checked_in_by_name: string | null; method: string; event_tickets: { holder_name: string } | null }[])
    .map(r => ({ id: r.id, name: r.event_tickets?.holder_name ?? '—', at: r.checked_in_at, by: r.checked_in_by_name, method: r.method }))
  const dayLabel = mode === 'diario'
    ? `Check-in de hoje (${new Date(`${day}T12:00:00`).toLocaleDateString('pt-BR')})`
    : 'Check-in de chegada'

  return (
    <main className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      <div>
        <BackLink href={canManage ? `/${slug}/eventos/${classId}` : `/${slug}/eventos?todos=1`} className="text-xs text-gray-400 hover:text-gray-700">{canManage ? '← Painel do evento' : '← Eventos'}</BackLink>
        <h1 className="text-xl font-bold text-gray-900 mt-1">{school.name} — {turma.name}</h1>
        <p className="text-sm text-gray-500">{[eventDatesLabel(turma.starts_at, turma.ends_at), turma.location].filter(Boolean).join(' · ')}</p>
        {canManage && (
          <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold">
            <Link href={`/${slug}/escolas/${turma.school_id}/turmas/${classId}#checkin`} className="text-brand-600 hover:text-brand-800">Ingressos e credenciadores →</Link>
            <a href={`/${slug}/checkin/${classId}/presenca`} className="text-brand-600 hover:text-brand-800">Baixar lista de presença (CSV)</a>
          </div>
        )}
      </div>
      <CheckinStation slug={slug} classId={classId} total={total ?? 0} checked={checked ?? 0} recent={recent} dayLabel={dayLabel} />
    </main>
  )
}
