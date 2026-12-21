'use client'

import { useState, useEffect } from 'react'
import { QrCode, Download } from 'lucide-react'

// `shortUrl` (link curto /l/<código>) e o QR Code servem pra divulgar o
// formulário sozinho — WhatsApp, Instagram, cartaz — sem depender da página
// pública do evento.
export function DirectEnrollLinkBox({ path, shortUrl, fileName }: { path: string; shortUrl?: string | null; fileName?: string }) {
  const [copied, setCopied] = useState<'full' | 'short' | null>(null)
  const [url, setUrl] = useState('')
  const [qr, setQr] = useState<string | null>(null)

  useEffect(() => {
    setUrl(`${window.location.origin}${path}`)
  }, [path])

  async function copy(value: string, which: 'full' | 'short') {
    await navigator.clipboard.writeText(value).catch(() => {})
    setCopied(which)
    setTimeout(() => setCopied(null), 3000)
  }

  async function showQr() {
    const QRCode = (await import('qrcode')).default
    setQr(await QRCode.toDataURL(shortUrl || url, { width: 720, margin: 2 }))
  }

  return (
    <div className="space-y-2">
      {shortUrl && (
        <div className="flex items-center gap-2 bg-white border border-brand-200 rounded-xl px-3 py-2">
          <input readOnly value={shortUrl}
            className="flex-1 text-sm font-semibold text-gray-800 bg-transparent outline-none truncate" />
          <button type="button" onClick={() => copy(shortUrl, 'short')}
            className="text-xs font-semibold text-brand-600 hover:text-brand-800 whitespace-nowrap flex-shrink-0">
            {copied === 'short' ? '✓ Copiado!' : 'Copiar link curto'}
          </button>
        </div>
      )}
      <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 py-2">
        <input readOnly value={url}
          className="flex-1 text-xs text-gray-600 bg-transparent outline-none truncate" />
        <button type="button" onClick={() => copy(url, 'full')}
          className="text-xs font-semibold text-brand-600 hover:text-brand-800 whitespace-nowrap flex-shrink-0">
          {copied === 'full' ? '✓ Copiado!' : 'Copiar'}
        </button>
      </div>
      {shortUrl !== undefined && (
        qr ? (
          <div className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="QR Code do formulário de inscrição" className="size-28" />
            <a href={qr} download={`${fileName ?? 'inscricao'}-qrcode.png`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-600">
              <Download className="size-3.5" aria-hidden /> Baixar QR Code
            </a>
          </div>
        ) : (
          <button type="button" onClick={showQr} disabled={!url}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            <QrCode className="size-3.5" aria-hidden /> Gerar QR Code para divulgar
          </button>
        )
      )}
    </div>
  )
}
