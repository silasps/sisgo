import Link from '@/components/ui/PrefetchLink'
import { CalendarDays, Plus } from 'lucide-react'
import { createAdminClient } from '@/lib/supabase/admin'
import { eventDatesLabel } from '@/lib/events/tickets'

type Edition = { id: string; name: string; starts_at: string | null; ends_at: string | null; active: boolean }

/**
 * Eventos ligados a uma escola ou organizados por um ministério (migration
 * 199) — na tela da unidade, com o caminho para criar mais um já ligado.
 * Cada evento abre o painel da edição mais recente, na área Eventos.
 */
export async function LinkedEventsCard({ slug, by, unitId, createHref }: {
  slug: string
  by: 'escola' | 'ministerio'
  unitId: string
  createHref?: string
}) {
  const { data } = await createAdminClient().from('schools')
    .select('id, name, school_classes(id, name, starts_at, ends_at, active)')
    .eq(by === 'escola' ? 'event_school_id' : 'event_ministry_id', unitId)
    .eq('school_type', 'evento').eq('active', true).order('name')
  const events = ((data ?? []) as unknown as { id: string; name: string; school_classes: Edition[] }[])
    .map(e => {
      const latest = [...e.school_classes].sort((a, b) => Number(b.active) - Number(a.active) || (b.starts_at ?? '').localeCompare(a.starts_at ?? ''))[0]
      return { ...e, latest }
    })
    .filter(e => !!e.latest)
  if (events.length === 0 && !createHref) return null

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-2">
      <h3 className="text-sm font-semibold text-gray-900">Eventos</h3>
      {events.length === 0 ? (
        <p className="text-xs text-gray-500">
          Nenhum evento {by === 'escola' ? 'ligado a esta escola' : 'organizado por este ministério'} ainda.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {events.map(e => (
            <li key={e.id}>
              <Link href={`/${slug}/eventos/${e.latest.id}`} className="flex items-start gap-2 rounded-lg px-1.5 py-1 text-xs hover:bg-gray-50">
                <CalendarDays size={14} className="mt-0.5 shrink-0 text-brand-600" aria-hidden />
                <span className="min-w-0">
                  <span className="block font-medium text-gray-900">{e.name === e.latest.name ? e.name : `${e.name} — ${e.latest.name}`}</span>
                  <span className="block text-gray-500">{eventDatesLabel(e.latest.starts_at, e.latest.ends_at) || 'Sem data definida'}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {createHref && (
        <Link href={createHref} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-800">
          <Plus size={13} aria-hidden /> Criar evento
        </Link>
      )}
    </div>
  )
}
