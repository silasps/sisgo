'use client'
/* eslint-disable @next/next/no-img-element -- imagens de blob: e de URL assinada temporária; o otimizador do next/image não serve aqui */

// Miniatura de documento que amplia ao clicar (certidão de antecedentes e
// outros anexos). A miniatura é uma imagem pequena gerada no envio
// (lib/files/compressDocument); ao clicar, abre o arquivo inteiro numa janela
// grande. PDF é desenhado como imagem no próprio aparelho (unpdf), porque o
// Chrome do Android não mostra PDF dentro da página.

import { useEffect, useState } from 'react'
import { Download, ExternalLink, FileText, Loader2, ZoomIn } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'

type Urls = { url: string | null; thumbUrl: string | null }

type Props = {
  /** Nome do documento (título da janela e texto alternativo). */
  label: string
  mime: string | null
  url?: string | null
  thumbUrl?: string | null
  /** Sem URLs prontas (ex.: cartão da lista): busca na hora de abrir. */
  loadUrls?: () => Promise<Urls>
  /** Nome do arquivo ao baixar (sem ele, usa o rótulo). */
  fileName?: string | null
  className?: string
}

const MAX_PDF_PAGES = 5

function PdfPages({ url, label, placeholder }: { url: string; label: string; placeholder: string | null }) {
  const [pages, setPages] = useState<string[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    const created: string[] = []
    ;(async () => {
      try {
        const res = await fetch(url)
        if (!res.ok) throw new Error('fetch')
        const { getDocumentProxy, renderPageAsImage } = await import('unpdf')
        const pdf = await getDocumentProxy(new Uint8Array(await res.arrayBuffer()))
        const total = Math.min(pdf.numPages, MAX_PDF_PAGES)
        for (let i = 1; i <= total; i++) {
          const png = await renderPageAsImage(pdf, i, { scale: 1.8 })
          created.push(URL.createObjectURL(new Blob([new Uint8Array(png as Uint8Array)], { type: 'image/png' })))
        }
        if (!cancelled) setPages([...created])
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
      created.forEach(u => URL.revokeObjectURL(u))
    }
  }, [url])

  if (failed) {
    return <iframe src={url} title={label} className="h-[75vh] w-full bg-white" />
  }
  if (!pages) {
    return (
      <div className="relative">
        {placeholder && <img src={placeholder} alt="" className="w-full blur-[2px] opacity-70" />}
        <div className={`${placeholder ? 'absolute inset-0' : 'py-16'} flex items-center justify-center gap-2 text-sm text-gray-600`}>
          <Loader2 className="size-4 animate-spin" aria-hidden /> Abrindo…
        </div>
      </div>
    )
  }
  return (
    <div className="space-y-3 bg-gray-100 p-2">
      {pages.map((src, i) => (
        <img key={src} src={src} alt={`${label}, página ${i + 1}`} className="mx-auto w-full max-w-3xl bg-white shadow-sm" />
      ))}
    </div>
  )
}

function extForMime(mime: string | null) {
  return mime === 'application/pdf' ? 'pdf' : mime === 'image/webp' ? 'webp' : mime === 'image/png' ? 'png' : 'jpg'
}

export function DocumentPreview({ label, mime, url, thumbUrl, loadUrls, fileName, className }: Props) {
  const [open, setOpen] = useState(false)
  const [urls, setUrls] = useState<Urls>({ url: url ?? null, thumbUrl: thumbUrl ?? null })
  const [loading, setLoading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const isPdf = mime === 'application/pdf'
  const downloadName = fileName?.trim() || `${label.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.${extForMime(mime)}`

  // A URL assinada é de outro domínio (Storage), onde o atributo download do
  // <a> não vale: baixa o arquivo e salva por um link local. Se o navegador
  // não deixar, pede ao Storage para entregar como download.
  async function handleDownload() {
    if (!urls.url) return
    setDownloading(true)
    try {
      const res = await fetch(urls.url)
      if (!res.ok) throw new Error('fetch')
      const href = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = href
      a.download = downloadName
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(href), 2000)
    } catch {
      window.open(`${urls.url}${urls.url.includes('?') ? '&' : '?'}download=${encodeURIComponent(downloadName)}`, '_blank')
    } finally {
      setDownloading(false)
    }
  }

  async function handleOpen() {
    if (!urls.url && loadUrls) {
      setLoading(true)
      try {
        setUrls(await loadUrls())
      } finally {
        setLoading(false)
      }
    }
    setOpen(true)
  }

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        disabled={loading}
        aria-label={`Ampliar ${label}`}
        title="Clique para ampliar"
        className={`group relative flex h-28 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-gray-50 hover:border-brand-300 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-brand-400 ${className ?? ''}`}
      >
        {urls.thumbUrl ? (
          <img src={urls.thumbUrl} alt="" className="h-full w-full object-cover object-top" />
        ) : (
          <span className="flex flex-col items-center gap-1 text-gray-500">
            <FileText className="size-6" aria-hidden />
            <span className="text-[10px] font-medium">{isPdf ? 'PDF' : 'Ver'}</span>
          </span>
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/25">
          {loading
            ? <Loader2 className="size-5 animate-spin text-white drop-shadow" aria-hidden />
            : <ZoomIn className="size-5 text-white opacity-0 drop-shadow group-hover:opacity-100" aria-hidden />}
        </span>
      </button>

      <Modal
        open={open && !!urls.url}
        onClose={() => setOpen(false)}
        title={label}
        size="xl"
        hideFooter
        headerExtra={urls.url ? (
          <>
            <button type="button" onClick={handleDownload} disabled={downloading}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-70">
              {downloading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Download className="size-3.5" aria-hidden />}
              {downloading ? 'Baixando…' : 'Baixar'}
            </button>
            <a href={urls.url} target="_blank" rel="noopener noreferrer"
              className="hidden min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-brand-50 sm:inline-flex">
              Abrir em nova aba <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </>
        ) : undefined}
      >
        {urls.url && (isPdf
          ? <PdfPages url={urls.url} label={label} placeholder={urls.thumbUrl} />
          : <div className="bg-gray-100 p-2"><img src={urls.url} alt={label} className="mx-auto h-auto w-full max-w-3xl bg-white" /></div>)}
      </Modal>
    </>
  )
}
