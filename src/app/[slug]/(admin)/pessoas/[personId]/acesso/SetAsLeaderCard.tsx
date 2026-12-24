'use client'

import { useState } from 'react'
import Link from '@/components/ui/PrefetchLink'

type OptionRow = { id: string; name: string }
export type Leadership = { type: 'school' | 'ministry'; id: string; name: string }

// Liderança tem um lugar só (princípio 1): o bloco "Liderança" no topo do
// Quadro de Obreiros de cada escola/ministério (components/units/
// UnitLeadershipCard). Daqui a ficha só mostra o que a pessoa lidera e leva
// até lá — com ?lider=<personId>, que já abre o "Definir líder" com ela escolhida.
export function SetAsLeaderCard({
  slug, personId, schools, ministries, currentLeaderships, primaryKey = null,
}: {
  slug: string
  personId: string
  schools: OptionRow[]
  ministries: OptionRow[]
  currentLeaderships: Leadership[]
  /** Liderança principal marcada (lib/units/primaryLeadership), "school:<id>" ou "ministry:<id>". */
  primaryKey?: string | null
}) {
  const [unitType, setUnitType] = useState<'school' | 'ministry'>('school')
  const [unitId, setUnitId] = useState('')
  const ledKeys = new Set(currentLeaderships.map(l => `${l.type}:${l.id}`))
  const options = (unitType === 'school' ? schools : ministries).filter(o => !ledKeys.has(`${unitType}:${o.id}`))
  const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400'
  const hasLeaderships = currentLeaderships.length > 0
  const teamHref = (type: 'school' | 'ministry', id: string) => `/${slug}/${type === 'school' ? 'escolas' : 'ministerios'}/${id}/equipe`

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-900 mb-1">Liderança</h2>
      <p className="text-xs text-gray-500 mb-3">
        Definir, trocar ou tirar líder é feito no Quadro de Obreiros de cada escola ou ministério. Daqui você vai
        direto para lá com esta pessoa já escolhida.
      </p>

      {hasLeaderships && (
        <ul className="space-y-1.5 mb-1">
          {currentLeaderships.map(l => (
            <li key={`${l.type}-${l.id}`} className="flex items-center justify-between gap-2 bg-gray-50 rounded-lg px-3 py-1.5">
              <span className="text-sm text-gray-700 min-w-0 truncate">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 mr-1.5">
                  {l.type === 'school' ? 'Escola' : 'Ministério'}
                </span>
                {l.name}
                {primaryKey === `${l.type}:${l.id}` && (
                  <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Principal</span>
                )}
              </span>
              <Link href={teamHref(l.type, l.id)} className="shrink-0 text-xs font-medium text-brand-600 hover:underline">
                Quadro de Obreiros →
              </Link>
            </li>
          ))}
        </ul>
      )}

      <details className={hasLeaderships ? 'mt-3 border-t border-gray-100 pt-3' : ''}>
        <summary className="text-sm text-brand-600 cursor-pointer select-none font-medium">
          {hasLeaderships ? '+ Tornar líder de outra unidade' : 'Tornar líder de uma escola ou ministério'}
        </summary>
        <div className="mt-3 space-y-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={unitType}
              onChange={e => { setUnitType(e.target.value as 'school' | 'ministry'); setUnitId('') }}
              className={INPUT}
              aria-label="Tipo de unidade"
            >
              <option value="school">Escola</option>
              <option value="ministry">Ministério</option>
            </select>
            <select value={unitId} onChange={e => setUnitId(e.target.value)} className={`${INPUT} flex-1`} aria-label="Unidade">
              <option value="" disabled>Selecionar {unitType === 'school' ? 'escola' : 'ministério'}...</option>
              {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>
          {unitId ? (
            <Link href={`${teamHref(unitType, unitId)}?lider=${personId}`}
              className="block w-full px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium rounded-lg text-center transition-colors">
              Abrir Quadro de Obreiros e definir como líder
            </Link>
          ) : (
            <span className="block w-full px-4 py-2 bg-brand-500/50 text-white text-sm font-medium rounded-lg text-center cursor-not-allowed" aria-disabled>
              Escolha a unidade
            </span>
          )}
        </div>
      </details>
    </div>
  )
}
