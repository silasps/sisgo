'use client'

import { ageOn, eventMembers, priceForFormData, type EventPrice } from '@/lib/school/eventForm'
import { formatBRL } from '@/lib/school/lodgingPrice'
import { StepNav, StepTitle, formatDateBR, tr } from './ui'
import type { EvFormData, StepProps } from './types'

export function PriceSummary({ d, data, price, lodgingBlock, waitlisted }: { d: StepProps['d']; data: EvFormData; price: EventPrice; lodgingBlock: boolean; waitlisted?: boolean }) {
  const s4 = data.s4 ?? {}
  const withLodging = data.ev?.hospedagem !== 'sem'
  const withPackages = price.lines.some(l => l.pacote || l.vinculada)
  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-2">
      <h3 className="font-bold text-gray-900">{d.termos.summary_title}</h3>
      {(lodgingBlock || withPackages) && (!withPackages || withLodging) && (
        <p className="text-xs text-gray-600">
          {withLodging
            ? tr(d.termos.summary_lodging_with, { arrival: formatDateBR(s4.data_chegada), departure: formatDateBR(s4.data_saida) })
            : d.termos.summary_lodging_without}
          {price.nights != null && ` · ${tr(d.termos.summary_nights, { n: price.nights })}`}
        </p>
      )}
      <dl className="space-y-1 text-sm">
        {price.lines.map((line, i) => (
          <div key={i} className="flex justify-between gap-3">
            <dt className="text-gray-700">
              {line.nome}
              {line.percent < 100 && line.age != null && <span className="ml-1 text-xs text-gray-500">({tr(d.familia.age, { n: line.age })})</span>}
              {(line.pacote || line.vinculada) && (
                <span className="block text-xs text-gray-500">
                  {[
                    line.vinculada ? d.termos.summary_linked : null,
                    line.pacote ?? null,
                    line.unidades ? tr(line.unidades.tipo === 'dia' ? d.termos.summary_days : d.termos.summary_nights_n, { n: line.unidades.n }) : null,
                    ...(line.adicionais ?? []).map(a => `+ ${a.titulo}`),
                  ].filter(Boolean).join(' · ')}
                </span>
              )}
            </dt>
            <dd className="shrink-0 font-semibold text-gray-900">
              {line.vinculada ? '—' : line.amount > 0 ? formatBRL(line.amount) : d.termos.summary_free}
            </dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 border-t border-gray-200 pt-2 text-base">
          <dt className="font-bold text-gray-900">{d.termos.summary_total}</dt>
          <dd className="font-black text-indigo-700">{price.total > 0 ? formatBRL(price.total) : d.termos.summary_free}</dd>
        </div>
      </dl>
      {price.capped && (
        <p className="text-xs text-gray-500">{tr(d.termos.summary_capped, { cap: formatBRL(price.lines[0]?.base ?? 0) })}</p>
      )}
      {price.missingDates && <p className="text-xs text-amber-700">{d.termos.summary_missing_dates}</p>}
      {waitlisted && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">{d.termos.summary_waitlist}</p>}
    </div>
  )
}

export function EtapaTermos({ d, data, config, pricing, event, busy, number, total, onBack, onSave, guidelines, paymentRequired, waitlisted }: StepProps & {
  guidelines: string[]
  paymentRequired: boolean
  waitlisted: boolean
}) {
  const ev = data.ev ?? { v: 1 as const }
  const terms = config.terms.length ? config.terms : d.termos.defaults
  const price = priceForFormData(config, pricing, data)
  const hasMinors = eventMembers(ev).some(m => {
    const age = ageOn(m.data_nascimento, event.start)
    return age != null && age < 18
  })
  const showGuidelines = guidelines.length > 0 && (!config.blocks.hospedagem || ev.hospedagem !== 'sem')

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    await onSave({
      ev: {
        aceite_termos: 'sim',
        ...(hasMinors ? { aceite_menores: 'sim' as const } : {}),
        ...(showGuidelines ? { aceite_orientacoes: 'sim' as const } : {}),
      },
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <StepTitle number={number} total={total} title={d.steps.termos} d={d} />

      <PriceSummary d={d} data={data} price={price} lodgingBlock={config.blocks.hospedagem} waitlisted={waitlisted} />

      <section className="space-y-3">
        <div>
          <h3 className="font-semibold text-gray-900">{d.termos.title}</h3>
          <p className="text-xs text-gray-500">{d.termos.intro}</p>
        </div>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-gray-700">
          {terms.map((term, i) => <li key={i}>{term}</li>)}
        </ol>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-yellow-200 bg-yellow-50 p-4">
          <input type="checkbox" required defaultChecked={ev.aceite_termos === 'sim'} className="mt-0.5 shrink-0 accent-yellow-600" />
          <span className="text-sm font-semibold text-yellow-900">{d.termos.accept}</span>
        </label>
        {hasMinors && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-gray-200 p-4">
            <input type="checkbox" required defaultChecked={ev.aceite_menores === 'sim'} className="mt-0.5 shrink-0 accent-indigo-600" />
            <span className="text-sm text-gray-800">{d.termos.minors}</span>
          </label>
        )}
      </section>

      {showGuidelines && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
          <h3 className="font-bold text-amber-900">{d.termos.guidelines_title}</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-amber-900">
            {guidelines.map((item, i) => <li key={i}>{item}</li>)}
          </ul>
          <label className="flex cursor-pointer items-start gap-3 border-t border-amber-200 pt-3">
            <input type="checkbox" required defaultChecked={ev.aceite_orientacoes === 'sim'} className="mt-0.5 shrink-0 accent-amber-600" />
            <span className="text-sm font-semibold text-amber-900">{d.termos.guidelines_accept}</span>
          </label>
        </section>
      )}

      <StepNav d={d} onBack={onBack} busy={busy}
        submitLabel={paymentRequired ? d.nav.go_payment : d.nav.submit}
        busyLabel={paymentRequired ? d.nav.saving : d.nav.submitting} />
    </form>
  )
}
