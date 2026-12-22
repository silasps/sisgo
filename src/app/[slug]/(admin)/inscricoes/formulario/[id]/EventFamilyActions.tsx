'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Copy, Link2Off, Loader2, UserCheck } from 'lucide-react'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { desvincularFamiliar, oferecerVaga } from './actions'

// Ações da equipe na inscrição de evento: desfazer o vínculo de quem tinha
// inscrição própria e foi incluído numa família, e oferecer a vaga a quem
// está na lista de espera. As duas pedem confirmação em modal.

export function UnlinkFamilyButton({ slug, organizationId, applicationId, nome, responsavel }: {
  slug: string; organizationId: string; applicationId: string; nome: string; responsavel: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null)

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={pending}
        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60">
        {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Link2Off className="size-3.5" aria-hidden />}
        {pending ? 'Desvinculando…' : 'Desvincular da família'}
      </button>
      {msg && <p className={`mt-1 text-xs ${msg.error ? 'text-red-600' : 'text-green-700'}`}>{msg.error ?? msg.ok}</p>}
      <ConfirmModal open={open} variant="warning" title="Desvincular da família"
        message={`A inscrição de ${nome} sai da família de ${responsavel} e volta a ser individual, com o pagamento e o ingresso dela. A acomodação da família é recalculada.`}
        confirmLabel="Desvincular" loadingLabel="Desvinculando…" loading={pending}
        onCancel={() => setOpen(false)}
        onConfirm={() => start(async () => {
          const result = await desvincularFamiliar(slug, organizationId, applicationId)
          setMsg(result)
          setOpen(false)
          if (result.ok) router.refresh()
        })} />
    </>
  )
}

export function OfferSpotButton({ slug, organizationId, applicationId, nome }: {
  slug: string; organizationId: string; applicationId: string; nome: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const [result, setResult] = useState<{ ok?: string; error?: string; url?: string } | null>(null)
  const [copied, setCopied] = useState(false)

  return (
    <div className="space-y-1.5">
      <button type="button" onClick={() => setOpen(true)} disabled={pending}
        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60">
        {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <UserCheck className="size-3.5" aria-hidden />}
        {pending ? 'Oferecendo…' : 'Oferecer vaga'}
      </button>
      {result?.error && <p className="text-xs text-red-600">{result.error}</p>}
      {result?.ok && <p className="text-xs text-green-700">{result.ok}</p>}
      {result?.url && (
        <button type="button" onClick={() => { navigator.clipboard?.writeText(result.url!).then(() => setCopied(true)).catch(() => {}) }}
          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline">
          <Copy className="size-3.5" aria-hidden /> {copied ? 'Link copiado' : 'Copiar link de pagamento'}
        </button>
      )}
      <ConfirmModal open={open} variant="warning" title="Oferecer vaga"
        message={`${nome} sai da lista de espera e passa a ocupar vaga (com a família, se houver). Se tiver valor a pagar, a pessoa recebe por e-mail o link para pagar; depois você aceita a inscrição como sempre.`}
        confirmLabel="Oferecer vaga" loadingLabel="Oferecendo…" loading={pending}
        onCancel={() => setOpen(false)}
        onConfirm={() => start(async () => {
          const r = await oferecerVaga(slug, organizationId, applicationId)
          setResult(r)
          setOpen(false)
          if (r.ok) router.refresh()
        })} />
    </div>
  )
}
