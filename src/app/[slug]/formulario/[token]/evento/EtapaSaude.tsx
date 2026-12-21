'use client'

import { InternationalPhoneField } from '@/components/ui/InternationalPhoneField'
import { eventMembers } from '@/lib/school/eventForm'
import { StepNav, StepTitle, TextField, tr } from './ui'
import type { StepProps } from './types'

function HealthFields({ d, prefix, values }: {
  d: StepProps['d']; prefix: string
  values: { alergias?: string; restricao?: string; medicamento?: string; condicao?: string }
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField label={d.saude.alergias} name={`${prefix}alergias`} defaultValue={values.alergias} optional={d.nav.optional} />
      <TextField label={d.saude.restricao} name={`${prefix}restricao`} defaultValue={values.restricao} optional={d.nav.optional} />
      <TextField label={d.saude.medicamento} name={`${prefix}medicamento`} defaultValue={values.medicamento} optional={d.nav.optional} />
      <TextField label={d.saude.condicao} name={`${prefix}condicao`} defaultValue={values.condicao} optional={d.nav.optional} />
    </div>
  )
}

export function EtapaSaude({ d, data, busy, number, total, onBack, onSave }: StepProps) {
  const s5 = data.s5 ?? {}
  const s12 = data.s12 ?? {}
  const ev = data.ev ?? { v: 1 as const }
  const members = eventMembers(ev)
  const firstName = (data.s1?.nome ?? '').split(' ')[0]

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const get = (k: string) => ((fd.get(k) as string | null) ?? '').trim()
    const medicamento = get('r_medicamento')
    await onSave({
      s5: {
        emergencia_nome: get('emergencia_nome'),
        emergencia_parentesco: get('emergencia_parentesco'),
        emergencia_telefone: get('emergencia_telefone'),
      },
      s12: {
        alergias: get('r_alergias'),
        restricao_alimentar: get('r_restricao'),
        usa_medicamento: medicamento ? 'sim' : 'não',
        med_nome: medicamento,
        saude_geral: get('r_condicao'),
      },
      ...(members.length ? {
        ev: {
          familia: (ev.familia ?? []).map(m => ({
            ...m,
            alergias: get(`m_${m.key}_alergias`),
            restricao_alimentar: get(`m_${m.key}_restricao`),
            medicamento: get(`m_${m.key}_medicamento`),
            condicao: get(`m_${m.key}_condicao`),
          })),
        },
      } : {}),
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <StepTitle number={number} total={total} title={d.steps.saude} d={d} />

      <section className="space-y-3">
        <div>
          <h3 className="font-semibold text-gray-900">{d.saude.emergency_title}</h3>
          <p className="text-xs text-gray-500">{d.saude.emergency_hint}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={d.saude.emergency_nome} name="emergencia_nome" defaultValue={s5.emergencia_nome} required />
          <TextField label={d.saude.emergency_parentesco} name="emergencia_parentesco" defaultValue={s5.emergencia_parentesco} required />
          <div className="sm:col-span-2">
            <InternationalPhoneField phoneName="emergencia_telefone" label={d.saude.emergency_telefone}
              defaultCountryIso="BR" defaultPhone={s5.emergencia_telefone} required accentRing="ring-indigo-400" />
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h3 className="font-semibold text-gray-900">{d.saude.health_title}</h3>
          <p className="text-xs text-gray-500">{d.saude.health_hint}</p>
        </div>
        <div className="rounded-xl border border-gray-200 p-4 space-y-3">
          {members.length > 0 && <p className="text-sm font-bold text-gray-900">{tr(d.saude.health_of, { nome: firstName || d.saude.you })}</p>}
          <HealthFields d={d} prefix="r_" values={{ alergias: s12.alergias, restricao: s12.restricao_alimentar, medicamento: s12.med_nome, condicao: s12.saude_geral }} />
        </div>
        {members.map(m => (
          <div key={m.key} className="rounded-xl border border-gray-200 p-4 space-y-3">
            <p className="text-sm font-bold text-gray-900">{tr(d.saude.health_of, { nome: m.nome.split(' ')[0] })}</p>
            <HealthFields d={d} prefix={`m_${m.key}_`}
              values={{ alergias: m.alergias, restricao: m.restricao_alimentar, medicamento: m.medicamento, condicao: m.condicao }} />
          </div>
        ))}
      </section>

      <StepNav d={d} onBack={onBack} busy={busy} />
    </form>
  )
}
