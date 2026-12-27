'use client'

import { useEffect, useState, useTransition } from 'react'
import { CheckCircle2, ChevronRight, Circle, ExternalLink, Loader2, PencilLine } from 'lucide-react'
import { DocumentBody } from '@/components/org-documents/DocumentBody'
import { PdfPages } from '@/components/ui/PdfPages'
import { getOrgDocDict } from '@/lib/i18n/orgDocuments'
import { AUDIENCE_LABELS } from '@/lib/org-documents/catalog'
import type { ReviewAnswer, ReviewDocument } from '@/lib/org-documents/review'
import { abrirPdfConferencia, responderConferencia } from './actions'

type Props = { slug: string; token: string; documents: ReviewDocument[] }

export function ReviewList({ slug, token, documents }: Props) {
  const [answers, setAnswers] = useState<Record<string, ReviewAnswer | null>>(() => Object.fromEntries(documents.map(d => [d.versionId, d.answer])))
  const [openId, setOpenId] = useState<string | null>(null)
  const open = documents.find(d => d.versionId === openId)
  useEffect(() => { window.scrollTo(0, 0) }, [openId])

  if (open) {
    return <Reader key={open.versionId} slug={slug} token={token} doc={open} answer={answers[open.versionId]}
      onClose={() => setOpenId(null)} onAnswered={a => { setAnswers(p => ({ ...p, [open.versionId]: a })); setOpenId(null) }} />
  }
  const done = documents.filter(d => answers[d.versionId]).length
  return (
    <>
      <p role="status" className="mb-3 text-sm text-gray-700">
        {done === documents.length ? 'Tudo conferido. Obrigado! Suas respostas já foram enviadas.' : `${done} de ${documents.length} conferidos`}
      </p>
      <ul className="space-y-3">
        {documents.map(doc => {
          const a = answers[doc.versionId]
          return (
            <li key={doc.versionId}>
              <button type="button" onClick={() => setOpenId(doc.versionId)} className="flex min-h-[64px] w-full items-center gap-3 rounded-xl border border-gray-200 bg-white p-4 text-left hover:border-brand-300">
                {!a ? <Circle className="size-5 shrink-0 text-gray-400" aria-hidden />
                  : a.status === 'ok' ? <CheckCircle2 className="size-5 shrink-0 text-green-700" aria-hidden />
                    : <PencilLine className="size-5 shrink-0 text-amber-700" aria-hidden />}
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-gray-900">{doc.title}</span>
                  <span className="block text-xs text-gray-600">{doc.requiresSignature ? 'Quem assina' : 'Quem lê'}: {doc.audience.map(x => AUDIENCE_LABELS[x]).join(' · ')}</span>
                  <span className="block text-xs font-medium text-gray-700">{!a ? 'Falta conferir' : a.status === 'ok' ? 'Está certo' : 'Você pediu mudanças'}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-gray-400" aria-hidden />
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}

function Reader({ slug, token, doc, answer, onClose, onAnswered }: {
  slug: string; token: string; doc: ReviewDocument; answer: ReviewAnswer | null
  onClose: () => void; onAnswered: (a: ReviewAnswer) => void
}) {
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [changing, setChanging] = useState(answer?.status === 'mudar')
  const [note, setNote] = useState(answer?.note ?? '')
  const [sending, setSending] = useState<'ok' | 'mudar' | null>(null)
  const [isPending, startTransition] = useTransition()

  useEffect(() => {
    if (doc.format !== 'pdf') return
    let cancelled = false
    abrirPdfConferencia(slug, token, doc.versionId).catch(() => ({ error: 'Não foi possível abrir o PDF.' })).then(res => {
      if (cancelled) return
      if ('error' in res) setError(res.error)
      else setPdfUrl(res.url)
    })
    return () => { cancelled = true }
  }, [slug, token, doc.versionId, doc.format])

  function send(status: 'ok' | 'mudar') {
    setError(null)
    setSending(status)
    startTransition(async () => {
      const res = await responderConferencia(slug, token, doc.versionId, status, note).catch(() => ({ error: 'Não foi possível enviar. Tente de novo.' }))
      if ('error' in res) setError(res.error)
      else onAnswered(res.answer)
    })
  }
  const loading = (status: 'ok' | 'mudar') => isPending && sending === status

  return (
    <div>
      <button type="button" onClick={onClose} disabled={isPending} className="mb-3 min-h-[32px] text-sm font-medium text-gray-600 hover:text-gray-900">← Voltar para a lista</button>
      <h2 className="text-lg font-bold text-gray-900">{doc.title}</h2>
      <div className="mt-3 rounded-xl border border-gray-200 bg-white">
        {doc.format === 'secoes'
          ? <div className="p-4 sm:p-5"><DocumentBody sections={doc.sections} d={getOrgDocDict('pt')} /></div>
          : pdfUrl
            ? <PdfPages url={pdfUrl} label={doc.title} maxPages={200} />
            : !error && <p className="flex items-center justify-center gap-2 py-16 text-sm text-gray-600"><Loader2 className="size-4 animate-spin" aria-hidden /> Abrindo…</p>}
      </div>
      {pdfUrl && (
        <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-[32px] items-center gap-1.5 text-xs font-medium text-gray-600 underline">
          <ExternalLink className="size-3.5" aria-hidden /> Abrir o PDF
        </a>
      )}

      {doc.requiresSignature && doc.declarations.length > 0 && (
        <section className="mt-5 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900">O que a pessoa declara ao assinar</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-gray-700">{doc.declarations.map((t, i) => <li key={i}>{t}</li>)}</ul>
          <p className="mt-3 text-xs text-gray-500">Depois ela informa nome completo e CPF (ou passaporte).</p>
        </section>
      )}

      <section className="mt-5 space-y-3 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <h3 className="font-semibold text-gray-900">Este documento está certo?</h3>
        {changing && (
          <label className="block text-sm font-medium text-gray-700">O que precisa mudar?
            <textarea value={note} onChange={e => setNote(e.target.value)} rows={5} maxLength={4000} placeholder="Diga a seção ou página e como deveria ficar."
              className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-400 sm:text-sm" />
          </label>
        )}
        {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {changing ? (
            <>
              <button type="button" onClick={() => send('mudar')} disabled={isPending} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
                {loading('mudar') ? <><Loader2 className="size-4 animate-spin" aria-hidden /> Enviando…</> : 'Enviar o que precisa mudar'}
              </button>
              <button type="button" onClick={() => { setChanging(false); setError(null) }} disabled={isPending} className="min-h-[44px] px-3 text-sm font-medium text-gray-600">Cancelar</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => send('ok')} disabled={isPending} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
                {loading('ok') ? <><Loader2 className="size-4 animate-spin" aria-hidden /> Enviando…</> : 'Está certo'}
              </button>
              <button type="button" onClick={() => setChanging(true)} disabled={isPending} className="min-h-[44px] rounded-xl border border-gray-300 px-4 text-sm font-semibold text-gray-800 hover:bg-gray-50">Precisa mudar</button>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
