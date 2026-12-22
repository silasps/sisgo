'use client'

import type { EventFormDict } from '@/lib/i18n/eventForm'
import { Loader2 } from 'lucide-react'
import { OrganizerContact, type OrganizerContactInfo } from '@/components/forms/OrganizerContact'

// Peças visuais do formulário de evento — mesmo estilo do formulário de
// escola (indigo, campos arredondados), mas sem os contextos de campo oculto/
// obrigatório configurável: aqui cada bloco é ligado ou desligado inteiro.

const INPUT = 'w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50'

function Label({ text, required, optional, htmlFor }: { text: string; required?: boolean; optional?: string; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-sm font-medium text-gray-700 mb-1">
      {text}
      {required ? <span className="text-red-500 ml-0.5">*</span> : optional ? <span className="text-gray-400 font-normal ml-1">{optional}</span> : null}
    </label>
  )
}

export function TextField({ label, name, defaultValue, required, optional, type = 'text', placeholder, min, max, hint, value, onChange, autoComplete }: {
  label: string; name?: string; defaultValue?: string; required?: boolean; optional?: string
  type?: string; placeholder?: string; min?: string; max?: string; hint?: string
  value?: string; onChange?: (value: string) => void; autoComplete?: string
}) {
  return (
    <div>
      <Label text={label} required={required} optional={optional} />
      <input name={name} type={type} defaultValue={value === undefined ? defaultValue : undefined}
        value={value} onChange={onChange ? e => onChange(e.target.value) : undefined}
        required={required} placeholder={placeholder} min={min} max={max} autoComplete={autoComplete}
        className={INPUT} />
      {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
    </div>
  )
}

export function TextAreaField({ label, name, defaultValue, optional, placeholder, rows = 2, value, onChange }: {
  label: string; name?: string; defaultValue?: string; optional?: string; placeholder?: string; rows?: number
  value?: string; onChange?: (value: string) => void
}) {
  return (
    <div>
      <Label text={label} optional={optional} />
      <textarea name={name} rows={rows} placeholder={placeholder}
        defaultValue={value === undefined ? defaultValue : undefined}
        value={value} onChange={onChange ? e => onChange(e.target.value) : undefined}
        className={`${INPUT} resize-none`} />
    </div>
  )
}

export function SelectField({ label, name, defaultValue, required, optional, options, placeholder, value, onChange }: {
  label: string; name?: string; defaultValue?: string; required?: boolean; optional?: string
  options: { value: string; label: string }[]; placeholder: string
  value?: string; onChange?: (value: string) => void
}) {
  return (
    <div>
      <Label text={label} required={required} optional={optional} />
      <select name={name} required={required}
        defaultValue={value === undefined ? (defaultValue ?? '') : undefined}
        value={value} onChange={onChange ? e => onChange(e.target.value) : undefined}
        className={INPUT}>
        <option value="" disabled>{placeholder}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
}

/** Escolha entre poucas opções em cartões grandes (fácil de tocar no celular). */
export function ChoiceCards<T extends string>({ name, value, onChange, options }: {
  name: string; value: T | undefined; onChange: (value: T) => void
  options: { value: T; label: string; hint?: string }[]
}) {
  return (
    <div className={`grid gap-2 ${options.length === 2 ? 'sm:grid-cols-2' : ''}`}>
      {options.map(o => {
        const active = value === o.value
        return (
          <label key={o.value}
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${active ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 hover:border-indigo-200'}`}>
            <input type="radio" name={name} value={o.value} checked={active} onChange={() => onChange(o.value)} required
              className="mt-0.5 accent-indigo-600" />
            <span>
              <span className="block text-sm font-semibold text-gray-900">{o.label}</span>
              {o.hint && <span className="mt-0.5 block text-xs text-gray-500">{o.hint}</span>}
            </span>
          </label>
        )
      })}
    </div>
  )
}

export function StepTitle({ number, total, title, d }: { number: number; total: number; title: string; d: EventFormDict }) {
  return (
    <div className="mb-6">
      <span className="text-xs font-bold text-indigo-500 uppercase tracking-widest">
        {d.nav.step_of.replace('{n}', String(number)).replace('{total}', String(total))}
      </span>
      <h2 className="text-xl font-bold text-gray-900 mt-1">{title}</h2>
      <div className="mt-3 h-1 rounded-full bg-indigo-100">
        <div className="h-1 rounded-full bg-indigo-500 transition-all" style={{ width: `${Math.round((number / total) * 100)}%` }} />
      </div>
    </div>
  )
}

export function ErrorBox({ children }: { children: React.ReactNode }) {
  return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{children}</div>
}

/** Rodapé de navegação da etapa: o botão de continuar fica DENTRO do <form> (CLAUDE.md: estado de carregamento). */
export function StepNav({ d, onBack, busy, submitLabel, busyLabel }: {
  d: EventFormDict; onBack?: () => void; busy: boolean; submitLabel?: string; busyLabel?: string
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-gray-100 pt-5">
      {onBack ? (
        <button type="button" onClick={onBack} disabled={busy}
          className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-60">
          ← {d.nav.back}
        </button>
      ) : <span />}
      <button type="submit" disabled={busy}
        className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60">
        {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {busy ? (busyLabel ?? d.nav.saving) : (submitLabel ?? d.nav.next)}
      </button>
    </div>
  )
}

/** "2027-02-14" → "14/02/2027" sem passar por Date (fuso não pode mudar o dia). */
export function formatDateBR(date?: string | null): string {
  const [y, m, day] = (date ?? '').slice(0, 10).split('-')
  return y && m && day ? `${day}/${m}/${y}` : ''
}

/** Soma dias numa data YYYY-MM-DD (UTC puro, sem fuso). */
export function addDays(date: string | null | undefined, days: number): string | undefined {
  if (!date) return undefined
  const t = Date.parse(`${date.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(t)) return undefined
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10)
}

export function tr(str: string, vars: Record<string, string | number>): string {
  return str.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`))
}

/** Rótulo da acomodação no plural, para os avisos de vaga ("mulheres", "casais"...). */
export function categoryPlural(d: EventFormDict, cat: 'masculina' | 'feminina' | 'casal' | 'familia'): string {
  return { masculina: d.cover.av_masculina, feminina: d.cover.av_feminina, casal: d.cover.av_casal, familia: d.cover.av_familia }[cat]
}

/** Aviso de vaga esgotada, mostrado assim que a categoria da pessoa é conhecida
 * (capa, "Seus dados", "Quem vem com você", hospedagem) — com a lista de
 * espera, ou com o contato da organização se o evento não tiver lista. */
export function AvailabilityNotice({ d, tipo, waitlist, contact, children }: {
  d: EventFormDict; tipo: string | null; waitlist: boolean
  contact: OrganizerContactInfo | null; children?: React.ReactNode
}) {
  return (
    <div role="status" className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-bold">{tipo ? tr(d.espera.title_cat, { tipo }) : d.espera.title_generic}</p>
      <p className="mt-1">{waitlist ? d.espera.body : d.espera.no_waitlist}</p>
      {!waitlist && <ContactLine d={d} contact={contact} className="mt-2" />}
      {children}
    </div>
  )
}

/** "Fale com a organização: e-mail · telefone" — some se não houver contato. */
export function ContactLine({ d, contact, className = '' }: { d: EventFormDict; contact: OrganizerContactInfo | null; className?: string }) {
  if (!contact?.email && !contact?.phone) return null
  return (
    <p className={`text-xs ${className}`}>
      <span className="mr-1">{d.contato.label}</span>
      <OrganizerContact contact={contact} />
    </p>
  )
}
