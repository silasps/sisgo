'use client'
/* eslint-disable @next/next/no-img-element -- páginas desenhadas no aparelho (blob:); o otimizador do next/image não serve aqui */

// PDF desenhado como imagem no próprio aparelho (unpdf), porque o Chrome do
// Android não mostra PDF dentro da página. As páginas aparecem conforme ficam
// prontas.

import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'

export function PdfPages({ url, label, placeholder = null, maxPages = 5, loadingLabel = 'Abrindo…', onDone, onFail }: {
  url: string
  label: string
  placeholder?: string | null
  maxPages?: number
  loadingLabel?: string
  /** Todas as páginas já estão na tela. */
  onDone?: () => void
  /** Não deu para desenhar: mostra o PDF do navegador no lugar. */
  onFail?: () => void
}) {
  const [pages, setPages] = useState<string[]>([])
  const [done, setDone] = useState(false)
  const [failed, setFailed] = useState(false)
  const callbacks = useRef({ onDone, onFail })
  useEffect(() => { callbacks.current = { onDone, onFail } })

  useEffect(() => {
    let cancelled = false
    const created: string[] = []
    setPages([])
    setDone(false)
    setFailed(false)
    ;(async () => {
      try {
        const res = await fetch(url)
        if (!res.ok) throw new Error('fetch')
        const { getDocumentProxy, renderPageAsImage } = await import('unpdf')
        const pdf = await getDocumentProxy(new Uint8Array(await res.arrayBuffer()))
        const total = Math.min(pdf.numPages, maxPages)
        for (let i = 1; i <= total && !cancelled; i++) {
          const png = await renderPageAsImage(pdf, i, { scale: 1.8 })
          if (cancelled) return
          created.push(URL.createObjectURL(new Blob([new Uint8Array(png as Uint8Array)], { type: 'image/png' })))
          setPages([...created])
        }
        if (cancelled) return
        setDone(true)
        callbacks.current.onDone?.()
      } catch {
        if (cancelled) return
        setFailed(true)
        callbacks.current.onFail?.()
      }
    })()
    return () => {
      cancelled = true
      created.forEach(u => URL.revokeObjectURL(u))
    }
  }, [url, maxPages])

  if (failed) {
    return <iframe src={url} title={label} className="h-[75vh] w-full bg-white" />
  }
  const loading = (
    <div className="flex items-center justify-center gap-2 text-sm text-gray-600">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {loadingLabel}
    </div>
  )
  if (pages.length === 0) {
    return (
      <div className="relative">
        {placeholder && <img src={placeholder} alt="" className="w-full blur-[2px] opacity-70" />}
        <div className={`${placeholder ? 'absolute inset-0' : 'py-16'} flex items-center justify-center`}>{loading}</div>
      </div>
    )
  }
  return (
    <div className="space-y-3 bg-gray-100 p-2">
      {pages.map((src, i) => (
        <img key={src} src={src} alt={`${label}, página ${i + 1}`} className="mx-auto w-full max-w-3xl bg-white shadow-sm" />
      ))}
      {!done && <div className="py-4">{loading}</div>}
    </div>
  )
}
