'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { CheckCircle2, Circle, ExternalLink, FileText, Loader2, MessageCircle } from 'lucide-react'
import { PdfPages } from '@/components/ui/PdfPages'
import { DocumentBody } from './DocumentBody'
import { abrirPdfDocumento, assinarDocumento, pedirConversaDocumento, type DocActionError } from '@/lib/org-documents/actions'
import type { DocSource } from '@/lib/org-documents/subject'
import type { SubjectDocument } from '@/lib/org-documents/pending'
import { formatCpf } from '@/lib/school/eventForm'
import { getOrgDocDict } from '@/lib/i18n/orgDocuments'

const MAX_PAGES = 200

const TONES = {
  amber: { btn: 'bg-amber-600 hover:bg-amber-700', check: 'accent-amber-600', ring: 'focus:ring-amber-400' },
  indigo: { btn: 'bg-indigo-600 hover:bg-indigo-700', check: 'accent-indigo-600', ring: 'focus:ring-indigo-400' },
  brand: { btn: 'bg-brand-500 hover:bg-brand-600', check: 'accent-brand-500', ring: 'focus:ring-brand-400' },
} as const

type Props = {
  source: DocSource
  documents: SubjectDocument[]
  lang?: string
  tone?: keyof typeof TONES
  defaultName?: string
  defaultCpf?: string
  /** Estrangeiro começa em passaporte. */
  foreigner?: boolean
  isMinor?: boolean
  /** Todos os que pedem assinatura já foram respondidos? */
  onProgress?: (complete: boolean) => void
}

/**
 * Lista de documentos para ler e assinar, um por vez. Fica dentro dos
 * formulários de inscrição (por isso nenhum campo tem `name` nem <form>
 * próprio) e em Meus documentos.
 */
export function DocumentsToSign({ source, documents, lang, tone = 'brand', defaultName, defaultCpf, foreigner, isMinor, onProgress }: Props) {
  const d = getOrgDocDict(lang)
  const [docs, setDocs] = useState(documents)
  const [openId, setOpenId] = useState<string | null>(null)
  const topRef = useRef<HTMLDivElement>(null)
  const [signer, setSigner] = useState({
    name: defaultName ?? '',
    type: (foreigner ? 'passaporte' : 'cpf') as 'cpf' | 'passaporte',
    number: foreigner ? '' : formatCpf(defaultCpf ?? ''),
    guardianName: '', guardianCpf: '',
  })

  const required = docs.filter(doc => doc.requiresSignature)
  const answered = required.filter(doc => doc.status !== 'pendente').length
  const complete = answered === required.length
  useEffect(() => { onProgress?.(complete) }, [complete, onProgress])

  const open = docs.find(doc => doc.id === openId) ?? null

  function show(id: string | null) {
    setOpenId(id)
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  function answeredDoc(id: string, patch: Partial<SubjectDocument>) {
    const next = docs.map(doc => doc.id === id ? { ...doc, ...patch } : doc)
    setDocs(next)
    // Emenda no próximo que falta, sem voltar à lista a cada assinatura.
    show(next.find(doc => doc.requiresSignature && doc.status === 'pendente')?.id ?? null)
  }

  return (
    <div ref={topRef} className="scroll-mt-32 space-y-3">
      {open ? (
        <OpenDocument key={open.id} doc={open} source={source} lang={lang} tone={tone} isMinor={!!isMinor}
          signer={signer} setSigner={setSigner} onClose={() => show(null)} onAnswered={answeredDoc} />
      ) : (
        <>
          {required.length > 0 && (
            <p className={`text-sm ${complete ? 'font-semibold text-green-700' : 'text-gray-600'}`} role="status">
              {complete ? d.all_done : d.count.replace('{done}', String(answered)).replace('{total}', String(required.length))}
            </p>
          )}
          <ul className="space-y-2">
            {docs.map(doc => (
              <li key={doc.id} className="rounded-xl border border-gray-200 bg-white p-4">
                <div className="flex items-start gap-3">
                  {doc.status === 'assinado' ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-green-600" aria-hidden />
                    : doc.status === 'conversa' ? <MessageCircle className="mt-0.5 size-5 shrink-0 text-blue-600" aria-hidden />
                    : doc.requiresSignature ? <Circle className="mt-0.5 size-5 shrink-0 text-amber-600" aria-hidden />
                    : <FileText className="mt-0.5 size-5 shrink-0 text-gray-400" aria-hidden />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900">{doc.title}</p>
                    {doc.summary && <p className="mt-0.5 text-xs text-gray-500">{doc.summary}</p>}
                    {doc.requiresSignature && (
                      <p className="mt-1 text-xs text-gray-600">
                        {doc.status === 'assinado' ? d.status_signed.replace('{date}', new Date(doc.signedAt!).toLocaleDateString(lang === 'en' ? 'en-US' : lang === 'es' ? 'es' : 'pt-BR', { timeZone: 'America/Sao_Paulo' }))
                          : doc.status === 'conversa' ? d.status_talk : d.status_pending}
                      </p>
                    )}
                    <button type="button" onClick={() => show(doc.id)}
                      className={`mt-3 inline-flex min-h-[44px] items-center rounded-xl px-4 text-sm font-semibold ${doc.requiresSignature && doc.status !== 'assinado'
                        ? `${TONES[tone].btn} text-white` : 'border border-gray-200 text-gray-700 hover:bg-gray-50'}`}>
                      {doc.requiresSignature && doc.status !== 'assinado' ? d.open : d.read_again}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

type Signer = { name: string; type: 'cpf' | 'passaporte'; number: string; guardianName: string; guardianCpf: string }

function OpenDocument({ doc, source, lang, tone, isMinor, signer, setSigner, onClose, onAnswered }: {
  doc: SubjectDocument
  source: DocSource
  lang?: string
  tone: keyof typeof TONES
  isMinor: boolean
  signer: Signer
  setSigner: React.Dispatch<React.SetStateAction<Signer>>
  onClose: () => void
  onAnswered: (id: string, patch: Partial<SubjectDocument>) => void
}) {
  const d = getOrgDocDict(lang)
  const t = TONES[tone]
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [contentReady, setContentReady] = useState(doc.format === 'secoes')
  // O PDF não pôde ser desenhado: o fim da leitura é declarado pela pessoa.
  const [manualRead, setManualRead] = useState(false)
  const [reachedEnd, setReachedEnd] = useState(false)
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const [talking, setTalking] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState<DocActionError | null>(null)
  const [isPending, startTransition] = useTransition()
  const [openedAt] = useState(() => new Date().toISOString())
  const endRef = useRef<HTMLDivElement>(null)
  const canSign = doc.requiresSignature && doc.status !== 'assinado'

  const { slug, tipo } = source
  const token = source.tipo === 'conta' ? '' : source.token
  useEffect(() => {
    if (doc.format !== 'pdf') return
    let cancelled = false
    const src: DocSource = tipo === 'conta' ? { tipo, slug } : { tipo, slug, token }
    abrirPdfDocumento(src, doc.versionId)
      .then(r => { if (!cancelled) { if ('url' in r) setPdfUrl(r.url); else setError(r.error) } })
      .catch(() => { if (!cancelled) setError('falha') })
    return () => { cancelled = true }
  }, [doc.format, doc.versionId, slug, tipo, token])

  // Libera a assinatura quando o fim do documento aparece na tela.
  useEffect(() => {
    const el = endRef.current
    if (!el || !contentReady || reachedEnd) return
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) setReachedEnd(true) })
    io.observe(el)
    return () => io.disconnect()
  }, [contentReady, reachedEnd])

  const pdfDone = useCallback(() => setContentReady(true), [])
  const pdfFailed = useCallback(() => setManualRead(true), [])

  function sign() {
    setError(null)
    startTransition(async () => {
      const res = await assinarDocumento(source, {
        versionId: doc.versionId,
        name: signer.name, documentType: signer.type, document: signer.number,
        declarations: doc.declarations.filter((_, i) => checked.has(i)),
        guardianName: signer.guardianName, guardianDocument: signer.guardianCpf,
        openedAt,
      }).catch(() => ({ error: 'falha' as const }))
      if ('error' in res) setError(res.error)
      else onAnswered(doc.id, { status: 'assinado', signedAt: res.signedAt })
    })
  }
  function talk() {
    setError(null)
    startTransition(async () => {
      const res = await pedirConversaDocumento(source, doc.versionId, note).catch(() => ({ error: 'falha' as const }))
      if ('error' in res) setError(res.error)
      else onAnswered(doc.id, { status: 'conversa' })
    })
  }

  const field = `mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-base text-gray-900 focus:outline-none focus:ring-2 sm:text-sm ${t.ring}`
  // Dentro do formulário de inscrição, Enter enviaria a etapa inteira.
  const noEnter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault()
  }

  return (
    <div onKeyDown={noEnter}>
      <button type="button" onClick={onClose} disabled={isPending} className="mb-3 min-h-[32px] text-sm font-medium text-gray-600 hover:text-gray-900">
        ← {d.close}
      </button>
      <h2 className="mb-1 text-lg font-bold text-gray-900">{doc.title}</h2>
      {lang && lang.slice(0, 2) !== 'pt' && <p className="mb-2 text-xs text-gray-500">{d.original_language}</p>}

      <div className="mt-3 rounded-xl border border-gray-200 bg-white">
        {doc.format === 'secoes'
          ? <div className="p-4 sm:p-5"><DocumentBody sections={doc.sections} d={d} /></div>
          : pdfUrl
            ? <PdfPages url={pdfUrl} label={doc.title} maxPages={MAX_PAGES} loadingLabel={d.loading} onDone={pdfDone} onFail={pdfFailed} />
            : !error && <p className="flex items-center justify-center gap-2 py-16 text-sm text-gray-600"><Loader2 className="size-4 animate-spin" aria-hidden /> {d.loading}</p>}
      </div>
      <div ref={endRef} className="h-px" />
      {pdfUrl && (
        <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-[32px] items-center gap-1.5 text-xs font-medium text-gray-600 underline">
          <ExternalLink className="size-3.5" aria-hidden /> {d.download}
        </a>
      )}

      {canSign && !reachedEnd && (manualRead ? (
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-gray-200 p-3 text-sm text-gray-700">
          <input type="checkbox" checked={false} onChange={() => setReachedEnd(true)} className={`mt-0.5 size-4 shrink-0 ${t.check}`} />
          {d.read_confirm}
        </label>
      ) : (
        <p className="mt-4 rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">{d.scroll_hint}</p>
      ))}

      {canSign && reachedEnd && !talking && (
        <div className="mt-5 space-y-4 rounded-xl border border-gray-200 p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900">{d.sign_title}</h3>
          {doc.declarations.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm text-gray-600">{d.declare}</legend>
              {doc.declarations.map((text, i) => (
                <label key={i} className="flex cursor-pointer items-start gap-3 rounded-xl border border-gray-200 p-3 text-sm text-gray-700">
                  <input type="checkbox" checked={checked.has(i)} className={`mt-0.5 size-4 shrink-0 ${t.check}`}
                    onChange={() => setChecked(prev => { const n = new Set(prev); if (!n.delete(i)) n.add(i); return n })} />
                  {text}
                </label>
              ))}
            </fieldset>
          )}
          <label className="block text-sm font-medium text-gray-700">{d.name}
            <input value={signer.name} onChange={e => setSigner(s => ({ ...s, name: e.target.value }))} autoComplete="name" className={field} />
          </label>
          <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
            <label className="block text-sm font-medium text-gray-700">{d.doc_type}
              <select value={signer.type} onChange={e => setSigner(s => ({ ...s, type: e.target.value as Signer['type'], number: '' }))} className={field}>
                <option value="cpf">{d.cpf}</option>
                <option value="passaporte">{d.passport}</option>
              </select>
            </label>
            <label className="block text-sm font-medium text-gray-700">{d.doc_number}
              <input value={signer.number} inputMode={signer.type === 'cpf' ? 'numeric' : 'text'} className={field}
                onChange={e => setSigner(s => ({ ...s, number: s.type === 'cpf' ? formatCpf(e.target.value) : e.target.value }))} />
            </label>
          </div>
          {isMinor && (
            <div className="space-y-3 rounded-xl bg-gray-50 p-4">
              <p className="text-sm font-semibold text-gray-800">{d.guardian_title}</p>
              <label className="block text-sm font-medium text-gray-700">{d.guardian_name}
                <input value={signer.guardianName} onChange={e => setSigner(s => ({ ...s, guardianName: e.target.value }))} className={`${field} bg-white`} />
              </label>
              <label className="block text-sm font-medium text-gray-700">{d.guardian_cpf}
                <input value={signer.guardianCpf} inputMode="numeric" onChange={e => setSigner(s => ({ ...s, guardianCpf: formatCpf(e.target.value) }))} className={`${field} bg-white`} />
              </label>
            </div>
          )}
          <p className="text-xs text-gray-500">{d.legal}</p>
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{d.errors[error]}</p>}
          <button type="button" onClick={sign} disabled={isPending}
            className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-60 ${t.btn}`}>
            {isPending ? <><Loader2 className="size-4 animate-spin" aria-hidden /> {d.signing}</> : d.sign}
          </button>
          {doc.status !== 'conversa' && (
            <button type="button" onClick={() => { setTalking(true); setError(null) }} disabled={isPending}
              className="min-h-[32px] w-full text-center text-sm text-gray-600 underline hover:text-gray-900">
              {d.talk}
            </button>
          )}
        </div>
      )}

      {canSign && talking && (
        <div className="mt-5 space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-4 sm:p-5">
          <h3 className="font-semibold text-gray-900">{d.talk_title}</h3>
          <p className="text-sm text-gray-700">{d.talk_body}</p>
          <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={1000} placeholder={d.talk_ph} aria-label={d.talk_title} className={`${field} bg-white`} />
          {error && <p role="alert" className="text-sm font-medium text-red-700">{d.errors[error]}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={talk} disabled={isPending}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
              {isPending ? <><Loader2 className="size-4 animate-spin" aria-hidden /> {d.talk_sending}</> : d.talk_send}
            </button>
            <button type="button" onClick={() => setTalking(false)} disabled={isPending} className="min-h-[44px] px-3 text-sm font-medium text-gray-600">{d.cancel}</button>
          </div>
        </div>
      )}
      {!canSign && error && <p role="alert" className="mt-3 text-sm font-medium text-red-700">{d.errors[error]}</p>}
      {canSign && !reachedEnd && error && <p role="alert" className="mt-3 text-sm font-medium text-red-700">{d.errors[error]}</p>}
    </div>
  )
}
