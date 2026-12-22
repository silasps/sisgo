'use client'

import { useState } from 'react'
import { BedDouble, Link2 } from 'lucide-react'
import { formatBRL } from '@/lib/school/lodgingPrice'
import {
  ageOn, bandFor, eventDays, eventMembers, priceForFormData, TITULAR,
  type EventChoice, type EventPackage,
} from '@/lib/school/eventForm'
import { ErrorBox, StepNav, StepTitle, formatDateBR, tr } from './ui'
import type { StepProps } from './types'

/** "R$ 80,00 por dia" — preço do pacote na unidade dele. */
export function packagePriceLabel(d: StepProps['d'], pkg: EventPackage): string {
  if (pkg.price <= 0) return d.pacote.free
  const value = formatBRL(pkg.price)
  if (pkg.unit === 'dia') return tr(d.cover.per_day, { value })
  if (pkg.unit === 'noite') return tr(d.cover.per_night, { value })
  return tr(d.cover.per_person, { value })
}

type PersonRow = { key: string; nome: string; data_nascimento?: string; linked: boolean }

// Etapa "Pacote": cada pessoa escolhe o pacote (e os dias, se for por dia) e
// os adicionais. Familiar começa seguindo o responsável ("mesmo pacote") e
// pode trocar. Quem foi vinculado (inscrição própria) não escolhe aqui.
export function EtapaPacote({ d, data, config, pricing, event, busy, number, total, onBack, onSave, packagesFull }: StepProps) {
  const ev = data.ev ?? { v: 1 as const }
  const people: PersonRow[] = [
    { key: TITULAR, nome: data.s1?.nome ?? '', data_nascimento: data.s5?.data_nascimento, linked: false },
    ...eventMembers(ev).map(m => ({ key: m.key, nome: m.nome, data_nascimento: m.data_nascimento, linked: !!m.vinculo })),
  ]
  const [choices, setChoices] = useState<Record<string, EventChoice>>(() => {
    const initial = { ...(ev.escolhas ?? {}) }
    if (!initial[TITULAR] && config.packages.length === 1) initial[TITULAR] = { pacote: config.packages[0].id }
    return initial
  })
  const [error, setError] = useState('')
  const days = eventDays(event.start, event.end)
  const titularName = (data.s1?.nome ?? '').split(' ')[0] || d.pacote.you

  function setChoice(key: string, patch: Partial<EventChoice> | null) {
    setChoices(prev => {
      const next = { ...prev }
      if (patch === null) delete next[key]
      else {
        const base: EventChoice = prev[key] ?? (key !== TITULAR ? prev[TITULAR] : undefined) ?? { pacote: '' }
        next[key] = { ...base, ...patch }
      }
      return next
    })
  }

  const preview = priceForFormData(config, pricing, { ...data, ev: { ...ev, escolhas: choices } })

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    for (const person of people) {
      if (person.linked) continue
      const choice = choices[person.key] ?? (person.key !== TITULAR ? choices[TITULAR] : undefined)
      const pkg = config.packages.find(p => p.id === choice?.pacote)
      const nome = person.key === TITULAR ? d.pacote.you : person.nome
      if (!pkg) { setError(tr(d.pacote.package_required, { nome })); return }
      if (pkg.unit === 'dia' && !(choice?.dias?.length)) { setError(tr(d.pacote.days_required, { nome })); return }
      if (packagesFull[pkg.id] && ev.escolhas?.[person.key]?.pacote !== pkg.id) { setError(tr(d.pacote.sold_out_error, { titulo: pkg.title })); return }
    }
    // Familiar que segue o responsável não grava escolha própria.
    const clean = Object.fromEntries(Object.entries(choices).filter(([k, v]) => v.pacote && (k === TITULAR || people.some(p => p.key === k && !p.linked))))
    await onSave({ ev: { escolhas: clean } })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <StepTitle number={number} total={total} title={d.steps.pacote} d={d} />
      <p className="text-sm text-gray-600">{d.pacote.hint}</p>

      {people.map((person, i) => {
        const age = ageOn(person.data_nascimento, pricing.eventStart)
        const percent = bandFor(age, pricing.ageBands).percent
        const line = preview.lines[i]
        if (person.linked) {
          return (
            <div key={person.key} className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
              <p className="text-sm font-bold text-gray-900">{person.nome}</p>
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
                <Link2 className="size-3.5" aria-hidden /> {d.familia.linked_badge}
                {line?.pacote ? ` · ${line.pacote}` : ''}
              </p>
            </div>
          )
        }
        const following = person.key !== TITULAR && !choices[person.key]
        const choice = choices[person.key] ?? (person.key !== TITULAR ? choices[TITULAR] : undefined)
        const selected = config.packages.find(p => p.id === choice?.pacote)
        return (
          <fieldset key={person.key} className="space-y-3 rounded-xl border border-gray-200 p-4">
            <legend className="px-1 text-sm font-bold text-gray-900">
              {person.key === TITULAR ? `${person.nome || d.pacote.you} (${d.pacote.you})` : person.nome}
              {age != null && percent < 100 && (
                <span className="ml-2 rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-700">
                  {percent === 0 ? d.familia.value_free : tr(d.familia.value_pct, { pct: percent })}
                </span>
              )}
            </legend>

            {person.key !== TITULAR && (
              <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={following} className="accent-indigo-600"
                  onChange={e => setChoice(person.key, e.target.checked ? null : {})} />
                {tr(d.pacote.same_as, { nome: titularName })}
              </label>
            )}

            {!following && (<>
              <div className="grid gap-2">
                {config.packages.map(pkg => {
                  const soldOut = !!packagesFull[pkg.id] && ev.escolhas?.[person.key]?.pacote !== pkg.id
                  const active = selected?.id === pkg.id
                  return (
                    <label key={pkg.id}
                      className={`flex items-start gap-3 rounded-xl border p-3 transition-colors ${soldOut ? 'cursor-not-allowed border-gray-100 bg-gray-50 opacity-60' : active ? 'cursor-pointer border-indigo-500 bg-indigo-50' : 'cursor-pointer border-gray-200 hover:border-indigo-200'}`}>
                      <input type="radio" name={`pacote_${person.key}`} checked={active} disabled={soldOut} className="mt-1 accent-indigo-600"
                        onChange={() => setChoice(person.key, { pacote: pkg.id, dias: pkg.unit === 'dia' ? (choice?.dias ?? []) : undefined })} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="text-sm font-semibold text-gray-900">{pkg.title}</span>
                          <span className="text-sm font-bold text-indigo-700">{packagePriceLabel(d, pkg)}</span>
                        </span>
                        {pkg.description && <span className="mt-0.5 block whitespace-pre-line text-xs text-gray-500">{pkg.description}</span>}
                        <span className="mt-1 flex flex-wrap gap-1.5">
                          {pkg.lodging && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                              <BedDouble className="size-3" aria-hidden /> {d.pacote.includes_lodging}
                            </span>
                          )}
                          {soldOut && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">{d.pacote.sold_out}</span>}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>

              {selected?.unit === 'dia' && days.length > 0 && (
                <div>
                  <p className="mb-1.5 text-sm font-medium text-gray-700">{d.pacote.days_label}<span className="ml-0.5 text-red-500">*</span></p>
                  <div className="flex flex-wrap gap-2">
                    {days.map(day => {
                      const on = (choice?.dias ?? []).includes(day)
                      return (
                        <label key={day} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold ${on ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-gray-200 text-gray-600 hover:border-indigo-200'}`}>
                          <input type="checkbox" className="sr-only" checked={on}
                            onChange={() => setChoice(person.key, { dias: on ? (choice?.dias ?? []).filter(x => x !== day) : [...(choice?.dias ?? []), day].sort() })} />
                          {formatDateBR(day).slice(0, 5)}
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}

              {config.adicionais.length > 0 && (
                <div>
                  <p className="mb-1.5 text-sm font-medium text-gray-700">{d.pacote.addons_label} <span className="font-normal text-gray-400">{d.nav.optional}</span></p>
                  <div className="grid gap-1.5">
                    {config.adicionais.map(addon => {
                      const on = (choice?.adicionais ?? []).includes(addon.id)
                      return (
                        <label key={addon.id} className="flex cursor-pointer items-start gap-2 text-sm text-gray-800">
                          <input type="checkbox" checked={on} className="mt-0.5 accent-indigo-600"
                            onChange={() => setChoice(person.key, { adicionais: on ? (choice?.adicionais ?? []).filter(x => x !== addon.id) : [...(choice?.adicionais ?? []), addon.id] })} />
                          <span>
                            <span className="font-medium">{addon.title}</span>
                            <span className="ml-1.5 text-xs font-semibold text-indigo-700">{addon.price > 0 ? `+ ${formatBRL(addon.price)}` : d.pacote.free}</span>
                            {addon.description && <span className="block text-xs text-gray-500">{addon.description}</span>}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
            </>)}

            {line && line.amount > 0 && <p className="text-right text-xs font-semibold text-gray-600">{formatBRL(line.amount)}</p>}
          </fieldset>
        )
      })}

      {preview.total > 0 && !preview.missingDates && (
        <p className="rounded-xl bg-green-50 px-4 py-3 text-sm font-semibold text-green-800">
          {tr(d.hospedagem.estimate, { value: formatBRL(preview.total) })}
        </p>
      )}

      {error && <ErrorBox>{error}</ErrorBox>}
      <StepNav d={d} onBack={onBack} busy={busy} />
    </form>
  )
}
