'use client'

import { useState } from 'react'
import { Plus, Trash2, Users } from 'lucide-react'
import { ageOn, bandFor, formatCpf, isValidCpf, type EventMember, type EventRelation } from '@/lib/school/eventForm'
import type { DuplicateConflict } from '@/lib/school/eventFormServer'
import { conferirDuplicidadeEvento } from './actions'
import { DuplicateBox } from './EtapaDados'
import { ChoiceCards, ErrorBox, SelectField, StepNav, StepTitle, TextField, tr } from './ui'
import type { StepProps } from './types'

const TODAY = new Date().toISOString().slice(0, 10)

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `m${Date.now()}${Math.random().toString(36).slice(2, 7)}`
}

export function EtapaFamilia({ d, slug, token, data, pricing, busy, number, total, onBack, onSave }: StepProps) {
  const ev = data.ev ?? { v: 1 as const }
  const [modo, setModo] = useState<'individual' | 'familia' | undefined>(ev.modo)
  const [members, setMembers] = useState<EventMember[]>(ev.familia ?? [])
  const [error, setError] = useState('')
  const [conflicts, setConflicts] = useState<DuplicateConflict[]>([])
  const [checking, setChecking] = useState(false)
  const hasSpouse = members.some(m => m.parentesco === 'conjuge')

  function add(parentesco: EventRelation) {
    if (parentesco === 'conjuge' && hasSpouse) { setError(d.familia.one_spouse); return }
    setError('')
    setMembers(list => [...list, { key: newKey(), nome: '', parentesco, data_nascimento: '', sexo: '' }])
  }
  function update(key: string, patch: Partial<EventMember>) {
    setMembers(list => list.map(m => (m.key === key ? { ...m, ...patch } : m)))
  }
  function remove(key: string) {
    setMembers(list => list.filter(m => m.key !== key))
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    if (!modo) return
    const list = modo === 'familia' ? members : []
    if (modo === 'familia') {
      if (!list.length) { setError(d.familia.empty); return }
      if (list.some(m => !m.nome.trim() || !m.data_nascimento || !m.sexo)) { setError(d.familia.required_fields); return }
      if (list.some(m => m.cpf && !isValidCpf(m.cpf))) { setError('CPF inválido'); return }
      setChecking(true)
      const dup = await conferirDuplicidadeEvento(slug, token, list.map(m => ({ nome: m.nome, cpf: m.cpf, email: m.email, data_nascimento: m.data_nascimento })))
      setChecking(false)
      setConflicts(dup.conflicts ?? [])
      if (dup.conflicts?.length) return
    }
    await onSave({ ev: { modo, familia: list.map(m => ({ ...m, nome: m.nome.trim(), cpf: (m.cpf ?? '').replace(/\D/g, '') })) } })
  }

  const relationLabel: Record<EventRelation, string> = { conjuge: d.familia.conjuge, filho: d.familia.filho, dependente: d.familia.dependente }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <StepTitle number={number} total={total} title={d.steps.familia} d={d} />
      <ChoiceCards name="modo" value={modo} onChange={setModo}
        options={[
          { value: 'individual', label: d.familia.solo },
          { value: 'familia', label: d.familia.family, hint: d.familia.hint },
        ]} />

      {modo === 'familia' && (
        <div className="space-y-4">
          {members.map(m => {
            const sameType = members.filter(x => x.parentesco === m.parentesco)
            const typeIndex = sameType.length > 1 ? ` ${sameType.indexOf(m) + 1}` : ''
            const age = ageOn(m.data_nascimento, pricing.eventStart)
            const percent = bandFor(age, pricing.ageBands).percent
            return (
              <div key={m.key} className="rounded-xl border border-gray-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-gray-900">
                    {relationLabel[m.parentesco]}{typeIndex}
                    {age != null && <span className="ml-2 text-xs font-medium text-gray-500">{tr(d.familia.age, { n: age })}</span>}
                    {age != null && percent < 100 && (
                      <span className="ml-2 rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-700">
                        {percent === 0 ? d.familia.value_free : tr(d.familia.value_pct, { pct: percent })}
                      </span>
                    )}
                  </p>
                  <button type="button" onClick={() => remove(m.key)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-800">
                    <Trash2 className="size-3.5" aria-hidden /> {d.familia.remove}
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <TextField label={d.dados.nome} value={m.nome} onChange={v => update(m.key, { nome: v })} required />
                  </div>
                  <TextField label={d.dados.nascimento} type="date" value={m.data_nascimento} min="1900-01-01" max={TODAY}
                    onChange={v => update(m.key, { data_nascimento: v })} required />
                  <SelectField label={d.dados.sexo} value={m.sexo} onChange={v => update(m.key, { sexo: v as 'M' | 'F' })} required
                    placeholder={d.nav.select} options={[{ value: 'M', label: d.dados.masculino }, { value: 'F', label: d.dados.feminino }]} />
                  {(m.parentesco === 'conjuge' || (age != null && age >= 18)) && (<>
                    <TextField label={d.dados.cpf} value={m.cpf ? formatCpf(m.cpf) : ''} optional={d.nav.optional} placeholder="000.000.000-00"
                      onChange={v => update(m.key, { cpf: formatCpf(v) })} />
                    <TextField label={d.dados.email} type="email" value={m.email ?? ''} optional={d.nav.optional}
                      onChange={v => update(m.key, { email: v })} />
                    <TextField label={d.dados.celular} type="tel" value={m.celular ?? ''} optional={d.nav.optional}
                      onChange={v => update(m.key, { celular: v })} />
                    <p className="text-xs text-gray-400 sm:col-span-2">{d.familia.spouse_contact}</p>
                  </>)}
                </div>
              </div>
            )
          })}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-gray-600"><Users className="mr-1 inline size-4" aria-hidden />{d.familia.add_label}</span>
            {!hasSpouse && (
              <button type="button" onClick={() => add('conjuge')}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
                <Plus className="size-3.5" aria-hidden /> {d.familia.add_spouse}
              </button>
            )}
            <button type="button" onClick={() => add('filho')}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
              <Plus className="size-3.5" aria-hidden /> {d.familia.add_child}
            </button>
            <button type="button" onClick={() => add('dependente')}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50">
              <Plus className="size-3.5" aria-hidden /> {d.familia.add_other}
            </button>
          </div>
        </div>
      )}

      {error && <ErrorBox>{error}</ErrorBox>}
      <DuplicateBox d={d} conflicts={conflicts} />
      <StepNav d={d} onBack={onBack} busy={busy || checking} />
    </form>
  )
}
