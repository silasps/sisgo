'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { registrarRepasse, type PayoutState } from './actions'

export type OpenReceipt = { id: string; description: string; detail: string; net: number }

const INPUT = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-400'
const LABEL = 'text-xs text-gray-500 mb-1 block'
const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export function RepasseForm({ slug, unit, receipts, today }: { slug: string; unit: string; receipts: OpenReceipt[]; today: string }) {
  const [state, action] = useActionState<PayoutState, FormData>(registrarRepasse.bind(null, slug, unit), null)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const formRef = useRef<HTMLFormElement>(null)
  const chosen = receipts.filter(r => !skipped.has(r.id))
  // Em centavos: somar valores quebrados em ponto flutuante daria um total diferente do banco.
  const total = chosen.reduce((s, r) => s + Math.round(r.net * 100), 0) / 100

  // Erro não pode apagar o que foi preenchido (o React limpa o form depois da action).
  useEffect(() => {
    const form = formRef.current
    const keep = (e: Event) => e.preventDefault()
    form?.addEventListener('reset', keep)
    return () => form?.removeEventListener('reset', keep)
  }, [])

  const toggle = (id: string) => setSkipped(prev => {
    const next = new Set(prev)
    if (!next.delete(id)) next.add(id)
    return next
  })

  return (
    <form ref={formRef} action={action}>
      <input type="hidden" name="expected" value={total.toFixed(2)} />
      <ul className="divide-y divide-gray-100 max-h-96 overflow-y-auto">
        {receipts.map(r => (
          <li key={r.id}>
            <label className="flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50">
              <input type="checkbox" name="receipts" value={r.id} checked={!skipped.has(r.id)} onChange={() => toggle(r.id)} className="mt-0.5 w-4 h-4 accent-brand-500" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-gray-900">{r.description}</span>
                <span className="block text-xs text-gray-500 mt-0.5">{r.detail}</span>
              </span>
              <span className="text-sm font-semibold text-gray-900 shrink-0">{fmt(r.net)}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="border-t border-gray-100 p-4 space-y-3">
        <p className="text-sm text-gray-700">Faça a transferência no banco e registre aqui. O SISGO não movimenta o dinheiro.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="paid_on" className={LABEL}>Dia da transferência</label>
            <input id="paid_on" name="paid_on" type="date" required max={today} defaultValue={today} className={INPUT} />
          </div>
          <div>
            <label htmlFor="method" className={LABEL}>Como foi feita</label>
            <input id="method" name="method" defaultValue="Pix" maxLength={60} className={INPUT} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="proof" className={LABEL}>Comprovante (imagem ou PDF)</label>
            <input id="proof" name="proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className={INPUT} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="notes" className={LABEL}>Observação (quem lidera também vê)</label>
            <input id="notes" name="notes" maxLength={500} className={INPUT} />
          </div>
        </div>
        {state?.error && <p role="alert" className="text-sm rounded-lg px-3 py-2 border text-red-800 bg-red-50 border-red-200">{state.error}</p>}
        <SubmitButton disabled={!chosen.length} pendingText="Registrando…" className="w-full sm:w-auto min-h-11 px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg">
          Registrar repasse de {fmt(total)}
        </SubmitButton>
      </div>
    </form>
  )
}
