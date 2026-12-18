'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { TERMINATION_REASON_LABELS } from '@/lib/staff/terminationPolicy'
import { declarationText, REQUEST_KIND_LABEL, type RequestKind } from '@/lib/staff/leavePolicy'
import { enviarFormularioDesligamento } from '@/lib/staff/terminationActions'
import { LeaveKindFields, defaultKindValue } from './LeaveKindFields'

const chip = (on: boolean) =>
  `cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${on ? 'border-red-300 bg-red-50 text-red-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`

// Formulário de saída do obreiro — desligamento, desligamento temporário ou
// afastamento (até 3 meses). Respostas rápidas; o envio (com a declaração
// aceita) é o que formaliza o pedido, sem assinatura presencial.
export function TerminationForm({ orgId, slug, onDone, fixedKind, defaultEndsOn, defaultKeepRoom, submitAction }: {
  orgId: string
  slug: string
  onDone?: () => void
  /** Pedido iniciado pelo líder: o tipo já vem decidido. */
  fixedKind?: RequestKind
  defaultEndsOn?: string | null
  defaultKeepRoom?: boolean | null
  /** Link público (/desligamento/[token]): envia sem login. Padrão: Minha conta. */
  submitAction?: (fd: FormData) => Promise<{ ok: true } | { error: string }>
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [kindValue, setKindValue] = useState(() => defaultKindValue(fixedKind, defaultEndsOn, defaultKeepRoom))
  const isLeave = kindValue.kind !== 'definitivo'
  const [reason, setReason] = useState('')
  const [talked, setTalked] = useState('')
  const [agrees, setAgrees] = useState('')
  const [declared, setDeclared] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function submit(fd: FormData) {
    setError(null)
    start(async () => {
      const res = submitAction ? await submitAction(fd) : await enviarFormularioDesligamento(orgId, slug, fd)
      if ('error' in res) { setError(res.error); toast.error(res.error); return }
      toast.success('Formulário enviado.')
      onDone?.()
      router.refresh()
    })
  }

  return (
    <form action={submit} className="space-y-4">
      <LeaveKindFields value={kindValue} onChange={setKindValue} fixedKind={!!fixedKind} />
      <div>
        <p className="mb-1.5 text-xs font-medium text-gray-600">{isLeave ? 'Qual o motivo? *' : 'Por que você está saindo? *'}</p>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(TERMINATION_REASON_LABELS).filter(([k]) => k !== 'questao_disciplinar').map(([k, label]) => (
            <label key={k} className={chip(reason === k)}>
              <input type="radio" name="reason_category" value={k} className="sr-only" onChange={() => setReason(k)} />
              {label}
            </label>
          ))}
        </div>
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-gray-600">Quer contar mais? (opcional)</label>
        <textarea name="reason_text" rows={3} className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-200" />
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium text-gray-600">Você já conversou com a sua liderança sobre isso? *</p>
        <div className="flex gap-1.5">
          {[['sim', 'Sim'], ['nao', 'Ainda não']].map(([v, l]) => (
            <label key={v} className={chip(talked === v)}>
              <input type="radio" name="talked_to_leader" value={v} className="sr-only" onChange={() => setTalked(v)} />{l}
            </label>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium text-gray-600">Você está de acordo com a liderança nessa decisão? *</p>
        <div className="flex gap-1.5">
          {[['sim', 'Sim'], ['em_parte', 'Em parte'], ['nao', 'Não']].map(([v, l]) => (
            <label key={v} className={chip(agrees === v)}>
              <input type="radio" name="agrees_with_leadership" value={v} className="sr-only" onChange={() => setAgrees(v)} />{l}
            </label>
          ))}
        </div>
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-gray-600">{isLeave ? 'A partir de quando? (opcional)' : 'Data prevista de saída (opcional)'}</label>
        <input type="date" name="desired_last_day" className="rounded-lg border border-gray-200 px-3 py-2 text-sm" />
      </div>
      <label className="flex items-start gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
        <input type="checkbox" name="declaration" className="mt-0.5" checked={declared} onChange={e => setDeclared(e.target.checked)} />
        {declarationText(kindValue.kind)}
      </label>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button type="submit" disabled={pending || !reason || !talked || !agrees || !declared}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50">
        {pending && <Loader2 className="size-4 animate-spin" />}
        {pending ? 'Enviando…' : `Enviar pedido de ${REQUEST_KIND_LABEL[kindValue.kind].toLowerCase()}`}
      </button>
    </form>
  )
}
