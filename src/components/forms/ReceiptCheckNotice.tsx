'use client'

import { AlertTriangle, CheckCircle2, Info, Loader2 } from 'lucide-react'
import type { ReceiptCheckState } from './useReceiptCheck'

export type ReceiptCheckLabels = {
  running: string
  ok: string
  /** Com "{valor}" — usado quando o valor esperado foi encontrado. */
  okAmount: string
  /** Com "{valor}". */
  doubt: string
  notReceipt: string
  unreadable: string
}

// Resultado da leitura automática do comprovante, logo abaixo do arquivo (ver useReceiptCheck).
export function ReceiptCheckNotice({ state, labels, amountLabel }: { state: ReceiptCheckState; labels: ReceiptCheckLabels; amountLabel: string }) {
  if (state.status === 'idle') return null
  const fill = (text: string) => text.replace('{valor}', amountLabel)
  if (state.status === 'running') {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-white/70 px-3 py-2 text-xs text-gray-600" aria-live="polite">
        <Loader2 className="size-3.5 animate-spin" aria-hidden /> {labels.running}
      </p>
    )
  }
  const { check } = state
  const view = check.verdict === 'ok'
    ? { icon: CheckCircle2, tone: 'border-green-200 bg-white text-green-800', text: check.amount_ok ? fill(labels.okAmount) : labels.ok }
    : check.verdict === 'duvida'
      ? { icon: AlertTriangle, tone: 'border-amber-200 bg-amber-50 text-amber-900', text: fill(labels.doubt) }
      : check.verdict === 'nao_parece'
        ? { icon: AlertTriangle, tone: 'border-red-200 bg-red-50 text-red-800', text: labels.notReceipt }
        : { icon: Info, tone: 'border-gray-200 bg-white text-gray-600', text: labels.unreadable }
  return (
    <p className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${view.tone}`} aria-live="polite">
      <view.icon className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {view.text}
    </p>
  )
}
