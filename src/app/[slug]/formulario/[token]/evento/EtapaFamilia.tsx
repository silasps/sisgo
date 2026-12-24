'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { InternationalPhoneField } from '@/components/ui/InternationalPhoneField'
import { Link2, Loader2, Plus, Trash2, Users } from 'lucide-react'
import {
  ageOn, bandFor, eventLodgingCategory, formatCpf, isValidCpf, linkNeedsLodgingChoice, memberLodgesWithFamily, usesPackages,
  type EventMember, type EventRelation,
} from '@/lib/school/eventForm'
import type { DuplicateConflict, LinkCandidate } from '@/lib/school/eventFormServer'
import { conferirDuplicidadeEvento } from './actions'
import { DuplicateBox } from './EtapaDados'
import { everyoneLodges } from './Capa'
import { useStateBackup } from './formBackup'
import { AvailabilityNotice, categoryPlural, ChoiceCards, ContactLine, ErrorBox, SelectField, StepNav, StepTitle, TextField, tr } from './ui'
import type { StepProps } from './types'

const TODAY = new Date().toISOString().slice(0, 10)

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `m${Date.now()}${Math.random().toString(36).slice(2, 7)}`
}

/** Resultado da busca por CPF + nascimento de um familiar já inscrito. */
type Lookup = { sig: string; conflict: DuplicateConflict | null }

function lookupSig(m: EventMember): string | null {
  const cpf = (m.cpf ?? '').replace(/\D/g, '')
  return cpf.length === 11 && isValidCpf(cpf) && m.data_nascimento ? `${cpf}|${m.data_nascimento}` : null
}

export function EtapaFamilia({ d, slug, token, data, config, pricing, busy, number, total, onBack, onSave, categoriesFull, contact }: StepProps) {
  const ev = data.ev ?? { v: 1 as const }
  const [modo, setModo] = useState<'individual' | 'familia' | undefined>(ev.modo)
  const [members, setMembers] = useState<EventMember[]>(ev.familia ?? [])
  const [error, setError] = useState('')
  const [conflicts, setConflicts] = useState<DuplicateConflict[]>([])
  const [checking, setChecking] = useState(false)
  const [lookups, setLookups] = useState<Record<string, Lookup>>({})
  const [looking, setLooking] = useState<Record<string, boolean>>({})
  const requested = useRef<Record<string, string>>({})
  const hasSpouse = members.some(m => m.parentesco === 'conjuge')
  // Familiares em edição (estado, não campos com name): cópia local até salvar a etapa.
  const backup = useMemo(() => ({ modo, members }), [modo, members])
  useStateBackup(token, 'familia', backup, saved => {
    if (saved.modo === 'individual' || saved.modo === 'familia') setModo(saved.modo)
    if (Array.isArray(saved.members)) setMembers(saved.members)
  })

  // Assim que CPF e nascimento de um familiar estão completos, confere se
  // ele já tem inscrição neste evento — e, se for inscrição própria sozinha,
  // oferece vincular à família (em vez de bloquear no fim).
  useEffect(() => {
    if (modo !== 'familia') return
    for (const m of members) {
      if (m.vinculo) continue
      const sig = lookupSig(m)
      if (!sig || requested.current[m.key] === sig) continue
      requested.current[m.key] = sig
      setLooking(prev => ({ ...prev, [m.key]: true }))
      conferirDuplicidadeEvento(slug, token, [{ nome: m.nome, cpf: m.cpf, data_nascimento: m.data_nascimento }], { forFamily: true })
        .then(res => setLookups(prev => ({ ...prev, [m.key]: { sig, conflict: res.conflicts?.[0] ?? null } })))
        .catch(() => {})
        .finally(() => setLooking(prev => ({ ...prev, [m.key]: false })))
    }
  }, [members, modo, slug, token])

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
  function link(key: string, c: LinkCandidate) {
    update(key, {
      nome: c.nome, sexo: c.sexo, data_nascimento: c.data_nascimento,
      vinculo: { application_id: c.application_id, hospedagem: c.hospedagem, pacote_id: c.pacote_id },
    })
    setConflicts(list => list.filter(x => x.link?.application_id !== c.application_id))
    // O aviso "clique em Vincular" já foi atendido; se faltar outra pessoa,
    // o próximo "Continuar" confere de novo e avisa.
    setError('')
  }
  // Filho/dependente vinculado com hospedagem própria: fica com a família ou separado.
  function setJunto(key: string, junto: boolean) {
    setMembers(list => list.map(m => (m.key === key && m.vinculo ? { ...m, vinculo: { ...m.vinculo, junto } } : m)))
    setError('')
  }
  function unlink(key: string) {
    setMembers(list => list.map(m => {
      if (m.key !== key) return m
      const rest = { ...m }
      delete rest.vinculo
      return rest
    }))
    delete requested.current[key]
    setLookups(prev => { const next = { ...prev }; delete next[key]; return next })
  }

  // Acomodação da família como está agora — avisa já se ela esgotou.
  const lodgers = members.filter(m => m.nome.trim() && memberLodgesWithFamily(m))
  const category = modo ? eventLodgingCategory(data.s5?.sexo, modo === 'familia' ? lodgers : []) : null
  const soldOut = !usesPackages(config) && everyoneLodges(config) && !!category && !!categoriesFull?.[category]

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    if (!modo) return
    if (soldOut && !config.waitlist) return
    const list = modo === 'familia' ? members : []
    if (modo === 'familia') {
      if (!list.length) { setError(d.familia.empty); return }
      if (list.some(m => !m.nome.trim() || !m.data_nascimento || !m.sexo)) { setError(d.familia.required_fields); return }
      if (list.some(m => m.cpf && !isValidCpf(m.cpf))) { setError('CPF inválido'); return }
      const undecided = list.find(m => linkNeedsLodgingChoice(m) && typeof m.vinculo?.junto !== 'boolean')
      if (undecided) { setError(tr(d.familia.lodging_choice_required, { nome: undecided.nome.split(' ')[0] || undecided.nome })); return }
      setChecking(true)
      const dup = await conferirDuplicidadeEvento(slug, token, list.map(m => ({
        nome: m.nome, cpf: m.cpf, email: m.email, data_nascimento: m.data_nascimento, linked_application_id: m.vinculo?.application_id ?? null,
      })), { forFamily: true })
      setChecking(false)
      const found = dup.conflicts ?? []
      // Quem dá pra vincular aparece no cartão da pessoa (com o botão); o resto, no aviso de duplicidade.
      const byKey: Record<string, Lookup> = {}
      for (const c of found) {
        const m = list[c.index]
        const sig = m ? lookupSig(m) : null
        if (m && c.link && sig) { byKey[m.key] = { sig, conflict: c }; requested.current[m.key] = sig }
      }
      if (Object.keys(byKey).length) setLookups(prev => ({ ...prev, ...byKey }))
      setConflicts(found.filter(c => !c.link))
      // Quem dá pra vincular ainda sem escolha: diz o que fazer (senão o botão parece travado).
      const pending = found.filter(c => c.link)
      if (pending.length) setError(tr(d.familia.link_pending, { nomes: pending.map(c => c.link!.nome || c.nome).join(', ') }))
      if (found.length) return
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
            const sig = lookupSig(m)
            const lookup = lookups[m.key]
            const found = lookup && lookup.sig === sig ? lookup.conflict : null
            const header = (
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-gray-900">
                  {relationLabel[m.parentesco]}{typeIndex}
                  {age != null && <span className="ml-2 text-xs font-medium text-gray-500">{tr(d.familia.age, { n: age })}</span>}
                  {!m.vinculo && age != null && percent < 100 && (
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
            )

            if (m.vinculo) {
              return (
                <div key={m.key} className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
                  {header}
                  <p className="text-base font-semibold text-gray-900">{m.nome}</p>
                  <p className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                    <Link2 className="size-3.5" aria-hidden /> {d.familia.linked_badge}
                  </p>
                  <p className="text-xs text-gray-600">{d.familia.linked_note}</p>
                  {/* Tinha hospedagem própria: cônjuge fica com a família; filho/dependente escolhe. */}
                  {m.vinculo.hospedagem && (m.parentesco === 'conjuge' ? (
                    <p className="text-xs text-gray-600">{tr(d.familia.lodging_spouse, { nome: m.nome.split(' ')[0] || m.nome })}</p>
                  ) : (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-sm font-semibold text-gray-900">{tr(d.familia.lodging_question, { nome: m.nome.split(' ')[0] || m.nome })}</p>
                      <div className="flex flex-wrap gap-2">
                        {([true, false] as const).map(value => {
                          const active = m.vinculo?.junto === value
                          return (
                            <button key={String(value)} type="button" aria-pressed={active} onClick={() => setJunto(m.key, value)}
                              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${active ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-50'}`}>
                              {value ? d.familia.lodging_together : d.familia.lodging_separate}
                            </button>
                          )
                        })}
                      </div>
                      {m.vinculo.junto === true && <p className="text-xs text-gray-600">{d.familia.lodging_together_note}</p>}
                      {m.vinculo.junto === false && <p className="text-xs text-gray-600">{d.familia.lodging_separate_note}</p>}
                    </div>
                  ))}
                  <button type="button" onClick={() => unlink(m.key)} className="text-xs font-semibold text-indigo-700 underline underline-offset-2 hover:text-indigo-900">
                    {d.familia.unlink}
                  </button>
                </div>
              )
            }

            return (
              <div key={m.key} className="rounded-xl border border-gray-200 p-4 space-y-3">
                {header}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <TextField label={d.dados.nome} value={m.nome} onChange={v => update(m.key, { nome: v })} required />
                  </div>
                  <TextField label={d.dados.nascimento} type="date" value={m.data_nascimento} min="1900-01-01" max={TODAY}
                    onChange={v => update(m.key, { data_nascimento: v })} required />
                  <SelectField label={d.dados.sexo} value={m.sexo} onChange={v => update(m.key, { sexo: v as 'M' | 'F' })} required
                    placeholder={d.nav.select} options={[{ value: 'M', label: d.dados.masculino }, { value: 'F', label: d.dados.feminino }]} />
                  {/* CPF de todos (opcional): com ele dá pra achar quem já se inscreveu sozinho e vincular. */}
                  <TextField label={d.dados.cpf} value={m.cpf ? formatCpf(m.cpf) : ''} optional={d.nav.optional} placeholder="000.000.000-00"
                    onChange={v => update(m.key, { cpf: formatCpf(v) })}
                    hint={m.parentesco !== 'conjuge' && (age == null || age < 18) ? d.familia.cpf_link_hint : undefined} />
                  {(m.parentesco === 'conjuge' || (age != null && age >= 18)) && (<>
                    <TextField label={d.dados.email} type="email" value={m.email ?? ''} optional={d.nav.optional}
                      onChange={v => update(m.key, { email: v })} />
                    <InternationalPhoneField phoneName={`familia_${m.key}_celular`} label={d.dados.celular}
                      defaultPhone={m.celular} optionalLabel={d.nav.optional} accentRing="ring-indigo-400"
                      onChange={v => update(m.key, { celular: v })} />
                    <p className="text-xs text-gray-400 sm:col-span-2">{d.familia.spouse_contact}</p>
                  </>)}
                </div>
                {looking[m.key] && (
                  <Loader2 className="size-4 animate-spin text-gray-400" aria-label="…" />
                )}
                {found?.link && (
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-950">
                    <p className="font-semibold">{tr(d.familia.link_title, { nome: found.link.nome })}</p>
                    <p className="mt-1 text-xs">{d.familia.link_body}</p>
                    <button type="button" onClick={() => link(m.key, found.link!)}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700">
                      <Link2 className="size-3.5" aria-hidden /> {d.familia.link_action}
                    </button>
                  </div>
                )}
                {found && !found.link && (
                  <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                    <p className="font-semibold">{tr(d.dados.dup_line, { nome: m.nome || found.nome, por: found.por })}</p>
                    <p className="mt-1">{d.familia.link_blocked}</p>
                    <ContactLine d={d} contact={contact} className="mt-1" />
                  </div>
                )}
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

      {soldOut && category && (
        <AvailabilityNotice d={d} tipo={categoryPlural(d, category)} waitlist={config.waitlist} contact={contact} />
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
      <DuplicateBox d={d} conflicts={conflicts} contact={contact} />
      <StepNav d={d} onBack={onBack} busy={busy || checking} />
    </form>
  )
}
