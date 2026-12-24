'use client'

import { useState } from 'react'
import { InternationalPhoneField } from '@/components/ui/InternationalPhoneField'
import { formatCpf, isValidCpf } from '@/lib/school/eventForm'
import type { DuplicateConflict } from '@/lib/school/eventFormServer'
import { conferirDuplicidadeEvento } from './actions'
import { AvailabilityNotice, categoryPlural, ChoiceCards, ContactLine, ErrorBox, SelectField, StepNav, StepTitle, TextField, tr } from './ui'
import { everyoneLodges } from './Capa'
import type { StepProps } from './types'

const TODAY = new Date().toISOString().slice(0, 10)

export function DuplicateBox({ d, conflicts, contact }: { d: StepProps['d']; conflicts: DuplicateConflict[]; contact: StepProps['contact'] }) {
  if (!conflicts.length) return null
  return (
    <ErrorBox>
      <p className="font-semibold">{d.dados.dup_title}</p>
      {conflicts.map(c => <p key={c.index} className="mt-1">{tr(d.dados.dup_line, { nome: c.nome, por: c.por })}</p>)}
      <p className="mt-2 text-xs">{d.dados.dup_help}</p>
      <ContactLine d={d} contact={contact} className="mt-1" />
    </ErrorBox>
  )
}

export function EtapaDados({ d, slug, token, data, config, busy, number, total, onBack, onSave, categoriesFull, contact }: StepProps) {
  const s1 = data.s1 ?? {}
  const s5 = data.s5 ?? {}
  const s8 = data.s8 ?? {}
  const [brasileiro, setBrasileiro] = useState<'sim' | 'nao'>(s5.is_brasileiro === 'nao' ? 'nao' : 'sim')
  const [cpf, setCpf] = useState(s5.cpf ? formatCpf(s5.cpf) : '')
  const [cpfError, setCpfError] = useState(false)
  const [conflicts, setConflicts] = useState<DuplicateConflict[]>([])
  const [checking, setChecking] = useState(false)
  // Quem vem sozinho (sem bloco Família) e todo mundo se hospeda: já dá pra
  // saber pela resposta de sexo se ainda há vaga — avisa aqui, não no fim.
  const [sexo, setSexo] = useState(s5.sexo ?? '')
  const soloCategory = sexo === 'M' ? 'masculina' as const : sexo === 'F' ? 'feminina' as const : null
  const soldOut = !config.blocks.familia && everyoneLodges(config) && !!soloCategory && !!categoriesFull?.[soloCategory]

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (brasileiro === 'sim' && !isValidCpf(cpf)) { setCpfError(true); return }
    if (soldOut && !config.waitlist) return
    const fd = new FormData(e.currentTarget)
    const get = (k: string) => ((fd.get(k) as string | null) ?? '').trim()
    const nome = get('nome')
    const email = get('email').toLowerCase()
    const nascimento = get('data_nascimento')
    setChecking(true)
    const dup = await conferirDuplicidadeEvento(slug, token, [{ nome, cpf: brasileiro === 'sim' ? cpf : '', email, data_nascimento: nascimento }])
    setChecking(false)
    setConflicts(dup.conflicts ?? [])
    if (dup.conflicts?.length) return
    await onSave({
      s1: { nome },
      s5: {
        email,
        celular: get('celular'),
        celular_country: get('celular_country'),
        is_brasileiro: brasileiro,
        cpf: brasileiro === 'sim' ? cpf.replace(/\D/g, '') : '',
        passaporte: brasileiro === 'nao' ? get('passaporte') : '',
        nacionalidade: brasileiro === 'sim' ? 'Brasileira' : get('nacionalidade'),
        data_nascimento: nascimento,
        sexo: get('sexo'),
        cidade: get('cidade'),
        estado: get('estado'),
      },
      ...(config.blocks.igreja_base ? { s8: { igreja_nome: get('igreja_nome') } } : {}),
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <StepTitle number={number} total={total} title={d.steps.dados} d={d} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <TextField label={d.dados.nome} name="nome" defaultValue={s1.nome} required autoComplete="name" />
        </div>
        <TextField label={d.dados.email} name="email" type="email" defaultValue={s5.email} required autoComplete="email" />
        <InternationalPhoneField phoneName="celular" countryName="celular_country" label={d.dados.celular}
          defaultCountryIso={s5.celular_country || 'BR'} defaultPhone={s5.celular} required accentRing="ring-indigo-400" />
        <TextField label={d.dados.nascimento} name="data_nascimento" type="date" defaultValue={s5.data_nascimento} required min="1900-01-01" max={TODAY} />
        <SelectField label={d.dados.sexo} name="sexo" value={sexo} onChange={setSexo} required placeholder={d.nav.select}
          options={[{ value: 'M', label: d.dados.masculino }, { value: 'F', label: d.dados.feminino }]} />
        {soldOut && soloCategory && (
          <div className="sm:col-span-2">
            <AvailabilityNotice d={d} tipo={categoryPlural(d, soloCategory)} waitlist={config.waitlist} contact={contact} />
          </div>
        )}
        <div className="sm:col-span-2">
          <p className="mb-2 text-sm font-medium text-gray-700">{d.dados.brasileiro}<span className="ml-0.5 text-red-500">*</span></p>
          <ChoiceCards name="is_brasileiro" value={brasileiro} onChange={setBrasileiro}
            options={[{ value: 'sim', label: d.nav.yes }, { value: 'nao', label: d.nav.no }]} />
        </div>
        {brasileiro === 'sim' ? (
          <div>
            <TextField label={d.dados.cpf} name="cpf" value={cpf} required placeholder="000.000.000-00"
              onChange={v => { setCpf(formatCpf(v)); setCpfError(false) }} />
            {cpfError && <p className="mt-1 text-xs text-red-600">CPF inválido</p>}
          </div>
        ) : (<>
          <TextField label={d.dados.passaporte} name="passaporte" defaultValue={s5.passaporte} required />
          <TextField label={d.dados.nacionalidade} name="nacionalidade" defaultValue={s5.nacionalidade === 'Brasileira' ? '' : s5.nacionalidade} required />
        </>)}
        <TextField label={d.dados.cidade} name="cidade" defaultValue={s5.cidade} required autoComplete="address-level2" />
        <TextField label={d.dados.estado} name="estado" defaultValue={s5.estado} optional={d.nav.optional} autoComplete="address-level1" />
        {config.blocks.igreja_base && (
          <div className="sm:col-span-2">
            <TextField label={d.dados.igreja} name="igreja_nome" defaultValue={s8.igreja_nome} optional={d.nav.optional} placeholder={d.dados.igreja_hint} />
          </div>
        )}
      </div>
      <DuplicateBox d={d} conflicts={conflicts} contact={contact} />
      <StepNav d={d} onBack={onBack} busy={busy || checking} />
    </form>
  )
}
