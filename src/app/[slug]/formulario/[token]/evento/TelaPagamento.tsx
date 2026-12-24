'use client'

import { useRef, useState } from 'react'
import { Check, Copy, FileText, Loader2 } from 'lucide-react'
import { FileInputField } from '@/components/ui/FileInputField'
import { ReceiptCheckNotice } from '@/components/forms/ReceiptCheckNotice'
import { useReceiptCheck } from '@/components/forms/useReceiptCheck'
import type { PixInfo } from '@/lib/school/formConfig'
import type { EventPrice } from '@/lib/school/eventForm'
import { anexarComprovante } from '../actions'
import { enviarInscricaoEvento } from './actions'
import { PriceSummary } from './EtapaTermos'
import { ErrorBox } from './ui'
import type { EvFormData, StepProps } from './types'

// Pix manual: chave com botão de copiar + comprovante obrigatório. A
// inscrição só é enviada depois de o comprovante subir (o servidor também
// exige — enviarInscricaoEvento). `alreadySubmitted` = link reenviado pela
// equipe pra quem enviou sem comprovante: só anexa.
// O comprovante é lido no aparelho ao ser escolhido (useReceiptCheck): se
// não parecer Pix, avisa e pede "Enviar mesmo assim"; o resultado vai junto
// para a equipe ver (lib/payments/receiptCheck.ts).
export function TelaPagamento({ d, slug, token, data, price, lodgingBlock, pix, paymentInfo, alreadySubmitted, onBack, onDone }: {
  d: StepProps['d']; slug: string; token: string; data: EvFormData; price: EventPrice; lodgingBlock: boolean
  pix: PixInfo | null; paymentInfo: string | null; alreadySubmitted: boolean
  onBack?: () => void; onDone: (names: string[]) => void
}) {
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const receipt = useReceiptCheck({ amount: price.total, pixKey: pix?.key ?? null, beneficiary: pix?.beneficiary ?? null })
  // Arquivo que não parece comprovante: o 1º envio para e mostra "Enviar mesmo assim".
  const [needConfirm, setNeedConfirm] = useState(false)
  const confirmedRef = useRef(false)
  const amountLabel = price.total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  async function copyKey() {
    if (!pix) return
    try {
      await navigator.clipboard.writeText(pix.key)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt(d.pagamento.pix_title, pix.key)
    }
  }

  function onFile(file: File | null) {
    setNeedConfirm(false)
    confirmedRef.current = false
    receipt.onFile(file)
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    setSending(true)
    setError('')
    const check = await receipt.settle()
    if (check?.verdict === 'nao_parece' && !confirmedRef.current) { setNeedConfirm(true); setSending(false); return }
    const fd = new FormData(form)
    if (check) fd.set('comprovante_check', JSON.stringify({ ...check, ...(confirmedRef.current ? { confirmed: true } : {}) }))
    const attached = await anexarComprovante(slug, token, fd)
    if ('error' in attached) { setError(attached.error ?? d.nav.error_generic); setSending(false); return }
    if (alreadySubmitted) { onDone([]); return }
    const sent = await enviarInscricaoEvento(slug, token)
    if ('error' in sent) { setError(sent.error ?? d.nav.error_generic); setSending(false); return }
    onDone(sent.names ?? [])
  }

  return (
    <div className="space-y-5">
      <div className="text-center">
        <h2 className="text-2xl font-black text-gray-900">{d.pagamento.title}</h2>
        <p className="mt-1 text-sm text-gray-500">{d.pagamento.hint}</p>
      </div>

      <PriceSummary d={d} data={data} price={price} lodgingBlock={lodgingBlock} />

      <div className="rounded-2xl border border-green-200 bg-green-50 p-5 space-y-4">
        {pix && (
          <div className="space-y-2">
            <h3 className="font-bold text-gray-900">{d.pagamento.pix_title}</h3>
            <dl className="space-y-1 text-sm">
              {pix.key_type && <div><dt className="inline text-gray-600">{d.pagamento.pix_key_type}: </dt><dd className="inline font-medium text-gray-900">{pix.key_type}</dd></div>}
              {pix.beneficiary && <div><dt className="inline text-gray-600">{d.pagamento.pix_beneficiary}: </dt><dd className="inline font-medium text-gray-900">{pix.beneficiary}</dd></div>}
            </dl>
            <div className="flex items-center gap-2 rounded-xl border border-green-300 bg-white p-2 pl-3">
              <span className="min-w-0 flex-1 break-all font-mono text-sm text-gray-900">{pix.key}</span>
              <button type="button" onClick={copyKey}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700">
                {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                {copied ? d.pagamento.pix_copied : d.pagamento.pix_copy}
              </button>
            </div>
          </div>
        )}
        {paymentInfo && (
          <p className={`whitespace-pre-wrap text-sm text-gray-700 ${pix ? 'border-t border-green-200 pt-4' : ''}`}>{paymentInfo}</p>
        )}
        <form onSubmit={handleSubmit} className="space-y-3 border-t border-green-200 pt-4">
          <div>
            <label htmlFor="pagador_nome" className="mb-1 block text-sm font-medium text-gray-700">
              {d.pagamento.payer_name}<span className="ml-0.5 text-red-500">*</span>
            </label>
            <input id="pagador_nome" name="pagador_nome" required autoComplete="name" defaultValue={data.s1?.nome}
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-400" />
          </div>
          <FileInputField name="comprovante" required accept="application/pdf,image/jpeg,image/png,image/webp"
            tone="green" icon={<FileText size={16} aria-hidden />}
            title={d.pagamento.receipt_label} subtitle={d.pagamento.receipt_hint}
            badgeLabel={d.pagamento.file_required} readyLabel={d.pagamento.file_ready}
            dropLabel={d.pagamento.file_drop} dropHint={d.pagamento.file_drop_hint} attachedLabel={d.pagamento.file_attached}
            changeLabel={d.pagamento.file_change} removeLabel={d.pagamento.file_remove} onFileChange={onFile} />
          <ReceiptCheckNotice state={receipt.state} amountLabel={amountLabel} labels={{
            running: d.pagamento.check_running, ok: d.pagamento.check_ok, okAmount: d.pagamento.check_ok_amount,
            doubt: d.pagamento.check_doubt, notReceipt: d.pagamento.check_not_receipt, unreadable: d.pagamento.check_unreadable,
          }} />
          <p className="rounded-lg bg-white/70 px-3 py-2 text-xs font-medium text-green-900">{d.pagamento.notice}</p>
          {error && <ErrorBox>{error}</ErrorBox>}
          {needConfirm ? (
            <div className="space-y-2">
              <p className="text-xs text-gray-600">{d.pagamento.check_confirm}</p>
              <button type="submit" disabled={sending} onClick={() => { confirmedRef.current = true }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-green-600 bg-white px-4 py-3 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:opacity-60">
                {sending && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {sending ? d.pagamento.receipt_sending : d.pagamento.send_anyway}
              </button>
            </div>
          ) : (
            <button type="submit" disabled={sending}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60">
              {sending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {sending ? (receipt.state.status === 'running' ? d.pagamento.check_running : d.pagamento.receipt_sending) : d.pagamento.receipt_send}
            </button>
          )}
        </form>
      </div>

      {onBack && (
        <button type="button" onClick={onBack} disabled={sending}
          className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60">
          ← {d.nav.back}
        </button>
      )}
    </div>
  )
}
