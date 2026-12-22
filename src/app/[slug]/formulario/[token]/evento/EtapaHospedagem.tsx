'use client'

import { useState } from 'react'
import { BedDouble } from 'lucide-react'
import { formatBRL } from '@/lib/school/lodgingPrice'
import { eventLodgingCategory, eventMembers, packageLodging, priceForFormData, usesPackages } from '@/lib/school/eventForm'
import { addDays, AvailabilityNotice, categoryPlural, ChoiceCards, ContactLine, ErrorBox, formatDateBR, SelectField, StepNav, StepTitle, TextAreaField, TextField, tr } from './ui'
import type { StepProps } from './types'

export function EtapaHospedagem({ d, data, config, pricing, event, busy, number, total, onBack, onSave, categoriesFull, contact }: StepProps) {
  const s4 = data.s4 ?? {}
  const ev = data.ev ?? { v: 1 as const }
  // Com pacotes, quem se hospeda já foi decidido na escolha do pacote.
  const packages = usesPackages(config)
  const hasDayUse = !packages && config.day_use_price != null
  const [hosp, setHosp] = useState<'com' | 'sem' | undefined>(packages ? 'com' : ev.hospedagem ?? (hasDayUse ? undefined : 'com'))
  const [arrival, setArrival] = useState(s4.data_chegada || event.start?.slice(0, 10) || '')
  const [departure, setDeparture] = useState(s4.data_saida || event.end?.slice(0, 10) || '')
  const [error, setError] = useState('')

  const category = packages
    ? packageLodging(config, data as Record<string, unknown>).categoria
    : eventLodgingCategory(data.s5?.sexo, eventMembers(ev).filter(m => !m.vinculo || m.vinculo.hospedagem))
  const categoryLabel = category ? {
    masculina: d.hospedagem.cat_masculina, feminina: d.hospedagem.cat_feminina,
    casal: d.hospedagem.cat_casal, familia: d.hospedagem.cat_familia,
  }[category] : ''
  const categoryFull = hosp === 'com' && !!category && !!categoriesFull?.[category]
  const price = priceForFormData(config, pricing, {
    ...data, s4: { ...s4, data_chegada: arrival, data_saida: departure },
    ev: { ...ev, ...(packages ? {} : { hospedagem: hosp }) },
  } as Record<string, unknown>)
  // Véspera do primeiro dia até o dia seguinte ao último — quem chega antes
  // paga a diária a mais (com teto do pacote, ver lodgingPrice).
  const minDate = addDays(event.start, -1)
  const maxDate = addDays(event.end, 1)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    if (!hosp) return
    // Sem lista de espera, para aqui; com ela, o servidor confere e oferece a lista.
    if (categoryFull && !config.waitlist) { setError(tr(d.hospedagem.full, { tipo: categoryLabel })); return }
    if (hosp === 'com' && arrival && departure && departure < arrival) { setError(d.hospedagem.departure_before); return }
    const fd = new FormData(e.currentTarget)
    const get = (k: string) => ((fd.get(k) as string | null) ?? '').trim()
    await onSave({
      ...(packages ? {} : { ev: { hospedagem: hosp } }),
      s4: {
        data_chegada: hosp === 'com' ? arrival : '',
        horario_chegada: hosp === 'com' ? get('horario_chegada') : '',
        data_saida: hosp === 'com' ? departure : '',
        horario_saida: hosp === 'com' ? get('horario_saida') : '',
        meio_transporte: get('meio_transporte'),
        necessidades_acomodacao: hosp === 'com' ? get('necessidades_acomodacao') : '',
      },
    }, { checkCapacity: true })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <StepTitle number={number} total={total} title={d.steps.hospedagem} d={d} />

      {hasDayUse && (
        <div>
          <p className="mb-2 text-sm font-medium text-gray-700">{d.hospedagem.question}<span className="ml-0.5 text-red-500">*</span></p>
          <ChoiceCards name="hospedagem" value={hosp} onChange={setHosp}
            options={[{ value: 'com', label: d.hospedagem.with }, { value: 'sem', label: d.hospedagem.without }]} />
        </div>
      )}

      {hosp === 'com' && (<>
        {category && (
          <div className={`flex items-start gap-3 rounded-xl border p-4 ${categoryFull ? 'border-red-200 bg-red-50' : 'border-indigo-100 bg-indigo-50'}`}>
            <BedDouble className={`mt-0.5 size-5 shrink-0 ${categoryFull ? 'text-red-600' : 'text-indigo-600'}`} aria-hidden />
            <div>
              <p className="text-sm font-semibold text-gray-900">{d.hospedagem.type}: {categoryLabel}</p>
              <p className="mt-0.5 text-xs text-gray-600">
                {categoryFull ? tr(d.hospedagem.full, { tipo: categoryLabel }) : d.hospedagem.type_hint}
              </p>
              {categoryFull && !config.waitlist && <ContactLine d={d} contact={contact} className="mt-1 text-gray-600" />}
            </div>
          </div>
        )}
        {categoryFull && config.waitlist && category && (
          <AvailabilityNotice d={d} tipo={categoryPlural(d, category)} waitlist contact={contact} />
        )}
        {event.start && event.end && (
          <p className="text-sm text-gray-600">{tr(d.hospedagem.dates_hint, { start: formatDateBR(event.start), end: formatDateBR(event.end) })}</p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={d.hospedagem.arrival} type="date" value={arrival} onChange={setArrival} required min={minDate} max={maxDate} />
          <TextField label={d.hospedagem.arrival_time} name="horario_chegada" type="time" defaultValue={s4.horario_chegada} optional={d.nav.optional} />
          <TextField label={d.hospedagem.departure} type="date" value={departure} onChange={setDeparture} required min={arrival || minDate} max={maxDate} />
          <TextField label={d.hospedagem.departure_time} name="horario_saida" type="time" defaultValue={s4.horario_saida} optional={d.nav.optional} />
        </div>
      </>)}

      {hosp && (
        <div className="grid gap-4">
          <SelectField label={d.hospedagem.transport} name="meio_transporte" defaultValue={s4.meio_transporte} optional={d.nav.optional} placeholder={d.nav.select}
            options={[
              { value: 'carro', label: d.hospedagem.transport_carro },
              { value: 'onibus', label: d.hospedagem.transport_onibus },
              { value: 'aviao', label: d.hospedagem.transport_aviao },
              { value: 'carona', label: d.hospedagem.transport_carona },
              { value: 'outro', label: d.hospedagem.transport_outro },
            ]} />
          {hosp === 'com' && (
            <TextAreaField label={d.hospedagem.special} name="necessidades_acomodacao" defaultValue={s4.necessidades_acomodacao}
              optional={d.nav.optional} placeholder={d.hospedagem.special_hint} />
          )}
        </div>
      )}

      {hosp && price.total > 0 && !price.missingDates && (
        <p className="rounded-xl bg-green-50 px-4 py-3 text-sm font-semibold text-green-800">
          {tr(d.hospedagem.estimate, { value: formatBRL(price.total) })}
        </p>
      )}

      {error && <ErrorBox>{error}</ErrorBox>}
      <StepNav d={d} onBack={onBack} busy={busy} />
    </form>
  )
}
