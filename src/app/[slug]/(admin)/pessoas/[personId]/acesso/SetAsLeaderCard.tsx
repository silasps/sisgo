'use client'

import { useState } from 'react'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'

type OptionRow = { id: string; name: string }
export type Leadership = { type: 'school' | 'ministry'; id: string; name: string }

export function SetAsLeaderCard({
  action, removeAction, schools, ministries, currentLeaderships, primaryKey = null,
}: {
  action: (formData: FormData) => void
  removeAction: (formData: FormData) => void
  schools: OptionRow[]
  ministries: OptionRow[]
  currentLeaderships: Leadership[]
  /** Liderança principal marcada (lib/units/primaryLeadership), "school:<id>" ou "ministry:<id>". */
  primaryKey?: string | null
}) {
  const [unitType, setUnitType] = useState<'school' | 'ministry'>('school')
  // Uma pessoa pode liderar vários ministérios e escolas — só não oferece o
  // que ela já lidera (inserir de novo dava erro).
  const ledKeys = new Set(currentLeaderships.map(l => `${l.type}:${l.id}`))
  const options = (unitType === 'school' ? schools : ministries).filter(o => !ledKeys.has(`${unitType}:${o.id}`))
  const INPUT = 'border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400'
  const hasLeaderships = currentLeaderships.length > 0

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-900 mb-1">Liderança</h2>
      <p className="text-xs text-gray-400 mb-3">
        Torna esta pessoa líder (ou colíder, se já houver um) de uma escola ou ministério da base. Ela pode
        liderar mais de um: cada liderança soma às outras. Quem ainda não tem login ganha um automaticamente.
      </p>

      {hasLeaderships && (
        <ul className="space-y-1.5 mb-1">
          {currentLeaderships.map(l => (
            <li key={`${l.type}-${l.id}`} className="flex items-center justify-between gap-2 bg-gray-50 rounded-lg px-3 py-1.5">
              <span className="text-sm text-gray-700 min-w-0 truncate">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 mr-1.5">
                  {l.type === 'school' ? 'Escola' : 'Ministério'}
                </span>
                {l.name}
                {primaryKey === `${l.type}:${l.id}` && (
                  <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Principal</span>
                )}
              </span>
              <form action={removeAction} className="shrink-0">
                <input type="hidden" name="unit_type" value={l.type} />
                <input type="hidden" name="unit_id" value={l.id} />
                <ConfirmSubmitButton confirmMessage={`Tirar esta pessoa da liderança de ${l.name}?`} className="text-xs text-red-400 hover:text-red-600 transition-colors">
                  Remover
                </ConfirmSubmitButton>
              </form>
            </li>
          ))}
        </ul>
      )}

      <details className={hasLeaderships ? 'mt-3 border-t border-gray-100 pt-3' : ''}>
        <summary className="text-sm text-brand-600 cursor-pointer select-none font-medium">
          {hasLeaderships ? '+ Adicionar outra liderança' : 'Definir como líder'}
        </summary>
        <form action={action} className="mt-3 space-y-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={unitType}
              onChange={e => setUnitType(e.target.value as 'school' | 'ministry')}
              className={INPUT}
            >
              <option value="school">Escola</option>
              <option value="ministry">Ministério</option>
            </select>
            <input type="hidden" name="unit_type" value={unitType} />
            <select key={unitType} name="unit_id" required defaultValue="" className={`${INPUT} flex-1`}>
              <option value="" disabled>Selecionar {unitType === 'school' ? 'escola' : 'ministério'}...</option>
              {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>
          <SubmitButton className="w-full px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium rounded-lg transition-colors">
            Definir como líder
          </SubmitButton>
        </form>
      </details>
    </div>
  )
}
