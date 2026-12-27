'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { Check, Copy, Loader2 } from 'lucide-react'
import type { EventPrice } from '@/lib/school/eventForm'
import { consultarPagamentoPix, iniciarPagamentoPix } from './actions'
import { PriceSummary } from './EtapaTermos'
import { ErrorBox, tr } from './ui'
import type { EvFormData, StepProps } from './types'

const POLL_MS = 5000

// Pagamento automático pela plataforma da base: QR + copia e cola do Pix ou,
// em PayPal e Stripe, botão para a página da plataforma. A tela consulta o
// pagamento a cada 5 s; quando cai, o servidor envia a inscrição sozinho
// (o webhook faz o mesmo, mesmo se a pessoa fechar a tela).
export function TelaPixAutomatico({ d, slug, token, data, price, lodgingBlock, returning, onBack, onDone }: {
  d: StepProps['d']; slug: string; token: string; data: EvFormData; price: EventPrice; lodgingBlock: boolean
  /** Voltou da página da plataforma: confere o pagamento antes de gerar outro. */
  returning: boolean
  onBack?: () => void; onDone: (names: string[]) => void
}) {
  const [charge, setCharge] = useState<{ amount: number; copyPaste: string | null; qrBase64: string | null; checkoutUrl: string | null; providerName: string } | null>(null)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [copied, setCopied] = useState(false)
  const [generating, startGenerate] = useTransition()
  const [checking, startCheck] = useTransition()
  const doneRef = useRef(false)

  const generate = useCallback(() => {
    setError('')
    startGenerate(async () => {
      const r = await iniciarPagamentoPix(slug, token)
      if ('error' in r) setError(r.error)
      else setCharge(r)
    })
  }, [slug, token])

  const check = useCallback(async (manual: boolean) => {
    if (doneRef.current) return
    const r = await consultarPagamentoPix(slug, token)
    if ('error' in r) { if (manual) setError(r.error); return }
    if (r.status === 'enviado') { doneRef.current = true; onDone(r.names); return }
    if (manual) setInfo(d.pagamento.auto_not_yet)
  }, [slug, token, onDone, d])

  const startedRef = useRef(false)
  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    void (async () => {
      if (returning) await check(false).catch(() => {})
      if (!doneRef.current) generate()
    })()
  }, [generate, check, returning])

  useEffect(() => {
    if (!charge && !returning) return
    const id = setInterval(() => { void check(false) }, POLL_MS)
    return () => clearInterval(id)
  }, [charge, check, returning])

  async function copyCode() {
    if (!charge?.copyPaste) return
    try {
      await navigator.clipboard.writeText(charge.copyPaste)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt(d.pagamento.auto_copy, charge.copyPaste)
    }
  }

  return (
    <div className="space-y-5">
      <div className="text-center">
        <h2 className="text-2xl font-black text-gray-900">{d.pagamento.title}</h2>
        <p className="mt-1 text-sm text-gray-500">{charge?.checkoutUrl ? d.pagamento.auto_hint_checkout : d.pagamento.auto_hint}</p>
      </div>

      <PriceSummary d={d} data={data} price={price} lodgingBlock={lodgingBlock} />

      <div className="rounded-2xl border border-green-200 bg-green-50 p-5 space-y-4 text-center">
        {generating && !charge && (
          <p className="inline-flex items-center gap-2 text-sm text-gray-600"><Loader2 className="size-4 animate-spin" /> {d.pagamento.auto_generating}</p>
        )}
        {charge && (
          <>
            {charge.copyPaste && <p className="text-sm text-gray-700">{d.pagamento.auto_scan}</p>}
            {charge.checkoutUrl && (
              <a href={charge.checkoutUrl}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-green-600 px-5 py-3 text-sm font-semibold text-white hover:bg-green-700 sm:w-auto">
                {tr(d.pagamento.auto_open, { plataforma: charge.providerName })}
              </a>
            )}
            {charge.qrBase64 && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`data:image/png;base64,${charge.qrBase64}`} alt="QR Code Pix" className="mx-auto w-56 max-w-full rounded-xl bg-white p-2" />
            )}
            {charge.copyPaste && (
              <div className="flex items-center gap-2 rounded-xl border border-green-300 bg-white p-2 pl-3 text-left">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-gray-700">{charge.copyPaste}</span>
                <button type="button" onClick={copyCode}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700">
                  {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                  {copied ? d.pagamento.pix_copied : d.pagamento.auto_copy}
                </button>
              </div>
            )}
            <p className="inline-flex items-center gap-2 text-sm font-medium text-green-800">
              <Loader2 className="size-4 animate-spin" /> {d.pagamento.auto_waiting}
            </p>
            <div>
              <button type="button" disabled={checking}
                onClick={() => { setInfo(''); startCheck(async () => { await check(true) }) }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-green-300 bg-white px-4 py-2 text-sm font-semibold text-green-800 hover:bg-green-100 disabled:opacity-60">
                {checking ? <><Loader2 className="size-4 animate-spin" /> {d.pagamento.auto_checking}</> : d.pagamento.auto_check}
              </button>
            </div>
            {info && <p className="text-xs text-gray-600">{info}</p>}
          </>
        )}
        {error && (
          <div className="space-y-3 text-left">
            <ErrorBox>{error}</ErrorBox>
            {!charge && (
              <button type="button" onClick={generate} disabled={generating}
                className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60">
                {generating ? <><Loader2 className="size-4 animate-spin" /> {d.pagamento.auto_generating}</> : d.pagamento.auto_retry}
              </button>
            )}
          </div>
        )}
      </div>

      {onBack && (
        <button type="button" onClick={onBack} className="text-sm font-medium text-gray-500 hover:text-gray-800">← {d.nav.back}</button>
      )}
    </div>
  )
}
