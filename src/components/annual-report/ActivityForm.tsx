'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { saveActivity, type ReportActionState } from '@/lib/annual-report/actions'
import { ACTIVITY_KINDS, ACTIVITY_KIND_LABELS, type UnitActivity } from '@/lib/annual-report/data'
import { BR_STATES, countryOptions } from '@/lib/annual-report/geo'

type Props = {
  slug: string
  scope: 'school' | 'ministry' | 'base'
  unitId: string | null
  activity?: UnitActivity
  /** Texto do botão que abre o formulário. */
  openLabel?: string
}

const input = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-400'
const label = 'block text-xs font-medium text-gray-500 mb-1'

// Mini formulário de registro do ano (prático, impacto ou evento) — abre
// num <details>; ao salvar, fecha e limpa.
export function ActivityForm({ slug, scope, unitId, activity, openLabel }: Props) {
  // Lista completa só no navegador: o nome do país vem do Intl e pode variar
  // entre servidor e navegador (evita diferença na hidratação).
  const [countries, setCountries] = useState<Array<{ iso: string; name: string }>>(() =>
    activity && activity.country !== 'BR'
      ? [{ iso: 'BR', name: 'Brasil' }, { iso: activity.country, name: activity.country }]
      : [{ iso: 'BR', name: 'Brasil' }])
  useEffect(() => { setCountries(countryOptions()) }, [])
  const states = BR_STATES
  const [state, send] = useActionState<ReportActionState, FormData>(saveActivity.bind(null, slug, scope, unitId), null)
  const [country, setCountry] = useState(activity?.country ?? 'BR')
  const formRef = useRef<HTMLFormElement>(null)
  const detailsRef = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    if (!state?.ok) return
    if (!activity) { formRef.current?.reset(); setCountry('BR') }
    if (detailsRef.current) detailsRef.current.open = false
  }, [state, activity])

  return (
    <details ref={detailsRef} className="group">
      <summary className={activity
        ? 'cursor-pointer text-xs text-brand-600 hover:text-brand-800 font-medium list-none'
        : 'cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium list-none'}>
        {openLabel ?? (activity ? 'Editar' : '+ Registrar')}
      </summary>
      <form ref={formRef} action={send} className="mt-3 p-3 rounded-lg border border-gray-200 bg-gray-50/60 space-y-3">
        {activity && <input type="hidden" name="id" value={activity.id} />}
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className={label}>Tipo</label>
            <select name="kind" defaultValue={activity?.kind ?? 'pratico'} className={input}>
              {ACTIVITY_KINDS.map(k => <option key={k} value={k}>{ACTIVITY_KIND_LABELS[k]}</option>)}
            </select>
          </div>
          <div>
            <label className={label}>Nome</label>
            <input name="title" required defaultValue={activity?.title} placeholder='Ex.: "Impacto de Carnaval", "Prático no Sertão"' className={input} />
          </div>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className={label}>País</label>
            <select name="country" value={country} onChange={e => setCountry(e.target.value)} className={input}>
              {countries.map(c => <option key={c.iso} value={c.iso}>{c.name}</option>)}
            </select>
          </div>
          {country === 'BR' && (
            <div>
              <label className={label}>Estado</label>
              <select name="state" defaultValue={activity?.state ?? ''} className={input}>
                <option value="">—</option>
                {states.map(s => <option key={s.uf} value={s.uf}>{s.name}</option>)}
              </select>
            </div>
          )}
          <div className={country === 'BR' ? '' : 'sm:col-span-2'}>
            <label className={label}>Cidade ou região</label>
            <input name="city" defaultValue={activity?.city ?? ''} placeholder="Ex.: Ilha do Marajó, Sertão, Lima" className={input} />
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className={label}>Início</label>
            <input type="date" name="starts_on" required defaultValue={activity?.starts_on ?? ''} className={input} />
          </div>
          <div>
            <label className={label}>Fim</label>
            <input type="date" name="ends_on" defaultValue={activity?.ends_on ?? ''} className={input} />
          </div>
          <div>
            <label className={label}>Pessoas alcançadas / público</label>
            <input name="people_reached" inputMode="numeric" defaultValue={activity?.people_reached ?? ''} className={input} />
          </div>
          <div>
            <label className={label}>Quantos da base foram</label>
            <input name="team_size" inputMode="numeric" defaultValue={activity?.team_size ?? ''} className={input} />
          </div>
        </div>
        <div>
          <label className={label}>Observação</label>
          <textarea name="notes" rows={2} defaultValue={activity?.notes ?? ''} placeholder="Ex.: 200 pessoas online, 40 bailarinas no palco"
            className={`${input} resize-none`} />
        </div>
        {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
        <SubmitButton className="px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors">
          Salvar
        </SubmitButton>
      </form>
    </details>
  )
}
