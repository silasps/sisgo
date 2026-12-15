import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'
import { deleteActivity } from '@/lib/annual-report/actions'
import { ACTIVITY_KIND_SHORT, fmtDate, type UnitActivity } from '@/lib/annual-report/data'
import { countryName } from '@/lib/annual-report/geo'
import { ActivityForm } from './ActivityForm'

const KIND_COLORS = {
  pratico: 'bg-sky-50 text-sky-700',
  impacto: 'bg-orange-50 text-orange-700',
  evento: 'bg-violet-50 text-violet-700',
} as const

/** Registros do ano (práticos, impactos, eventos) com "+ Registrar", editar e excluir. */
export function ActivityList({ slug, scope, unitId, activities, canEdit, emptyText }: {
  slug: string
  scope: 'school' | 'ministry' | 'base'
  unitId: string | null
  activities: UnitActivity[]
  canEdit: boolean
  emptyText?: string
}) {
  const remove = deleteActivity.bind(null, slug, scope, unitId)
  return (
    <div className="space-y-3">
      {canEdit && <ActivityForm slug={slug} scope={scope} unitId={unitId} />}
      {activities.length === 0 ? (
        <p className="text-sm text-gray-400">{emptyText ?? 'Nenhum registro no período.'}</p>
      ) : (
        <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg bg-white">
          {activities.map(a => {
            const place = a.country === 'BR'
              ? [a.city, a.state].filter(Boolean).join('/')
              : [a.city, countryName(a.country)].filter(Boolean).join(', ')
            return (
              <li key={a.id} className="px-3 py-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm text-gray-900">
                      <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded mr-2 ${KIND_COLORS[a.kind]}`}>{ACTIVITY_KIND_SHORT[a.kind]}</span>
                      <span className="font-medium">{a.title}</span>
                      {place && <span className="text-gray-500"> · {place}</span>}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {fmtDate(a.starts_on)}{a.ends_on && a.ends_on !== a.starts_on ? ` a ${fmtDate(a.ends_on)}` : ''}
                      {a.people_reached != null ? ` · ${a.people_reached.toLocaleString('pt-BR')} alcançados` : ''}
                      {a.team_size != null ? ` · equipe de ${a.team_size}` : ''}
                    </p>
                    {a.notes && <p className="text-xs text-gray-500 mt-0.5 whitespace-pre-line">{a.notes}</p>}
                  </div>
                  {canEdit && (
                    <form action={remove}>
                      <input type="hidden" name="id" value={a.id} />
                      <ConfirmSubmitButton confirmMessage={`Excluir o registro "${a.title}"?`} className="text-xs text-red-600 hover:text-red-700">
                        Excluir
                      </ConfirmSubmitButton>
                    </form>
                  )}
                </div>
                {canEdit && (
                  <div className="mt-1">
                    <ActivityForm slug={slug} scope={scope} unitId={unitId} activity={a} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
