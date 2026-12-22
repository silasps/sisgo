'use client'

import { BedDouble, CalendarDays, Clock, MapPin, Tag, Users, HeartHandshake, FileText } from 'lucide-react'
import { bandRanges, usesPackages, type EventFormConfig, type EventPricingInput } from '@/lib/school/eventForm'
import { formatBRL } from '@/lib/school/lodgingPrice'
import type { CategoriaHospedagem } from '@/lib/students/classCapacity'
import type { OrganizerContactInfo } from '@/components/forms/OrganizerContact'
import { packagePriceLabel } from './EtapaPacote'
import { categoryPlural, ContactLine, formatDateBR, tr } from './ui'
import type { EventInfo, StepProps } from './types'

/** Todo mundo que se inscreve se hospeda (sem day use nem pacote sem hospedagem) — aí a categoria já diz se há vaga. */
export function everyoneLodges(config: EventFormConfig): boolean {
  if (usesPackages(config)) return config.packages.every(p => p.lodging)
  return config.blocks.hospedagem && config.day_use_price == null
}

export function Capa({ d, config, pricing, event, full, resuming, onStart, categoriesFull, packagesFull, contact }: {
  d: StepProps['d']; config: EventFormConfig; pricing: EventPricingInput; event: EventInfo
  full: boolean; resuming: boolean; onStart: () => void
  categoriesFull: Record<CategoriaHospedagem, boolean> | null
  packagesFull: Record<string, boolean>
  contact: OrganizerContactInfo | null
}) {
  const packages = usesPackages(config)
  // Vagas esgotadas por categoria, sem números — só o que acabou.
  const allLodge = everyoneLodges(config)
  const fullCats = (['feminina', 'masculina', 'casal', 'familia'] as const)
    .filter(cat => categoriesFull?.[cat] && (config.blocks.familia || cat === 'masculina' || cat === 'feminina'))
  const soldOutPkgs = config.packages.filter(p => packagesFull[p.id])
  const canWait = config.waitlist
  const priceLines: string[] = []
  if (config.blocks.hospedagem && pricing.dailyRate != null) {
    priceLines.push(tr(d.cover.daily, { value: formatBRL(pricing.dailyRate) }))
    if (pricing.packagePrice != null) priceLines.push(tr(d.cover.daily_cap, { value: formatBRL(pricing.packagePrice) }))
  } else if (pricing.packagePrice) {
    priceLines.push(tr(d.cover.per_person, { value: formatBRL(pricing.packagePrice) }))
  }
  if (config.blocks.hospedagem && config.day_use_price != null) {
    priceLines.push(config.day_use_price > 0 ? tr(d.cover.day_use, { value: formatBRL(config.day_use_price) }) : d.cover.day_use_free)
  }
  const isFree = packages ? config.packages.every(p => p.price <= 0) && config.adicionais.every(a => a.price <= 0) : priceLines.length === 0
  const bands = bandRanges(pricing.ageBands).filter(b => b.percent < 100)

  return (
    <div className="space-y-5">
      <dl className="grid gap-3 sm:grid-cols-2">
        {(event.start || event.end) && (
          <div className="flex items-start gap-3 rounded-xl bg-gray-50 p-4">
            <CalendarDays className="mt-0.5 size-5 shrink-0 text-indigo-600" aria-hidden />
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-gray-500">{d.cover.dates}</dt>
              <dd className="text-sm font-semibold text-gray-900">
                {formatDateBR(event.start)}{event.end && event.end !== event.start ? ` — ${formatDateBR(event.end)}` : ''}
              </dd>
            </div>
          </div>
        )}
        {event.location && (
          <div className="flex items-start gap-3 rounded-xl bg-gray-50 p-4">
            <MapPin className="mt-0.5 size-5 shrink-0 text-indigo-600" aria-hidden />
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-gray-500">{d.cover.location}</dt>
              <dd className="text-sm font-semibold text-gray-900">{event.location}</dd>
            </div>
          </div>
        )}
      </dl>

      <div className="flex items-start gap-3 rounded-xl border border-gray-200 p-4">
        <Tag className="mt-0.5 size-5 shrink-0 text-indigo-600" aria-hidden />
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{d.cover.prices}</p>
          {packages ? (
            <ul className="space-y-2">
              {config.packages.map(pkg => (
                <li key={pkg.id} className={packagesFull[pkg.id] ? 'opacity-60' : ''}>
                  <p className="text-sm text-gray-900">
                    <span className="font-semibold">{pkg.title}</span> · {packagePriceLabel(d, pkg)}
                    {pkg.lodging && <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs text-indigo-700"><BedDouble className="size-3" aria-hidden />{d.cover.includes_lodging}</span>}
                    {packagesFull[pkg.id] && <span className="ml-1.5 rounded-full bg-red-50 px-1.5 text-xs font-semibold text-red-700">{d.pacote.sold_out}</span>}
                  </p>
                  {pkg.description && <p className="whitespace-pre-line text-xs text-gray-500">{pkg.description}</p>}
                </li>
              ))}
              {config.adicionais.length > 0 && (
                <li>
                  <p className="text-xs font-semibold text-gray-600">{d.cover.addons_title}</p>
                  {config.adicionais.map(a => (
                    <p key={a.id} className="text-xs text-gray-600">{a.title}{a.price > 0 ? ` · + ${formatBRL(a.price)}` : ''}</p>
                  ))}
                </li>
              )}
              {bands.map((b, i) => {
                const range = b.max == null ? tr(d.cover.range_from, { min: b.min }) : tr(d.cover.range_upto, { min: b.min, max: b.max })
                return (
                  <li key={`b${i}`} className="text-xs text-gray-600">
                    {b.percent === 0 ? tr(d.cover.band_free, { range }) : tr(d.cover.band_pct, { range, pct: b.percent })}
                  </li>
                )
              })}
            </ul>
          ) : isFree ? (
            <p className="text-sm font-semibold text-gray-900">{d.cover.free}</p>
          ) : (<>
            {priceLines.map((line, i) => <p key={i} className="text-sm text-gray-900">{line}</p>)}
            {bands.map((b, i) => {
              const range = b.max == null ? tr(d.cover.range_from, { min: b.min }) : tr(d.cover.range_upto, { min: b.min, max: b.max })
              return (
                <p key={`b${i}`} className="text-xs text-gray-600">
                  {b.percent === 0 ? tr(d.cover.band_free, { range }) : tr(d.cover.band_pct, { range, pct: b.percent })}
                </p>
              )
            })}
          </>)}
        </div>
      </div>

      {config.blocks.familia && (
        <div className="flex items-start gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
          <Users className="mt-0.5 size-6 shrink-0 text-amber-600" aria-hidden />
          <div>
            <p className="font-bold text-amber-900">{d.cover.family_title}</p>
            <p className="mt-1 text-sm text-amber-900">{d.cover.family_body}</p>
          </div>
        </div>
      )}

      {!full && (fullCats.length > 0 || soldOutPkgs.length > 0) && (
        <div className="flex items-start gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-amber-900">
          <Clock className="mt-0.5 size-5 shrink-0 text-amber-600" aria-hidden />
          <div className="space-y-1 text-sm">
            {fullCats.map(cat => {
              const tipo = allLodge ? categoryPlural(d, cat) : tr(d.cover.lodging_suffix, { tipo: categoryPlural(d, cat) })
              return <p key={cat} className="font-semibold">{tr(d.cover.sold_out_cat, { tipo })}</p>
            })}
            {soldOutPkgs.map(p => <p key={p.id} className="font-semibold">{tr(d.cover.sold_out_pkg, { titulo: p.title })}</p>)}
            {canWait ? <p>{d.cover.waitlist_hint}</p> : <ContactLine d={d} contact={contact} />}
          </div>
        </div>
      )}

      {full && !canWait ? (
        <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-center">
          <p className="text-sm font-semibold text-red-700">{d.cover.full}</p>
          <ContactLine d={d} contact={contact} className="text-red-700" />
        </div>
      ) : (<>
        {full && (
          <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-bold">{d.espera.title_generic}</p>
            <p className="mt-1">{d.cover.waitlist_hint}</p>
          </div>
        )}
        <button type="button" onClick={onStart}
          className="w-full rounded-xl bg-indigo-600 px-5 py-3.5 text-base font-bold text-white transition-colors hover:bg-indigo-700">
          {resuming ? d.cover.resume : d.cover.start}
        </button>
      </>)}
    </div>
  )
}

export function TelaEnviado({ d, names, email, family, eventInfo, eventInfoPdfUrl, waitlist, contact }: {
  d: StepProps['d']; names: string[]; email: string; family: boolean
  eventInfo: string | null; eventInfoPdfUrl: string | null
  waitlist: boolean; contact: OrganizerContactInfo | null
}) {
  return (
    <div className="space-y-6 py-6 text-center">
      <div>
        <HeartHandshake className="mx-auto mb-4 size-14 text-indigo-500" aria-hidden />
        <h2 className="mb-3 text-3xl font-black text-gray-900">{waitlist ? d.enviado.waitlist_title : d.enviado.title}</h2>
        {waitlist && <p className="mx-auto mb-3 max-w-md rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{d.enviado.waitlist_body}</p>}
        {names.length > 0 && <p className="text-base text-gray-700">{tr(d.enviado.body, { names: names.join(', ') })}</p>}
        {email && <p className="mt-1 text-sm text-gray-500">{tr(d.enviado.email, { email })}</p>}
      </div>
      {family && <p className="mx-auto max-w-md rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900">{d.enviado.family}</p>}
      {!waitlist && <p className="mx-auto max-w-md text-sm text-gray-600">{d.enviado.qr}</p>}
      <ContactLine d={d} contact={contact} className="text-gray-500" />
      {(eventInfo || eventInfoPdfUrl) && (
        <div className="mx-auto max-w-md space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-left">
          <h3 className="text-center font-bold text-gray-900">{d.enviado.info_title}</h3>
          {eventInfo && <p className="whitespace-pre-wrap text-sm text-gray-700">{eventInfo}</p>}
          {eventInfoPdfUrl && (
            <a href={eventInfoPdfUrl} target="_blank" rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700">
              <FileText size={16} aria-hidden /> {d.enviado.info_pdf}
            </a>
          )}
        </div>
      )}
    </div>
  )
}
