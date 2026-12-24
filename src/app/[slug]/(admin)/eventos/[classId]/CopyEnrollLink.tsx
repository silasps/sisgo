'use client'

import { useState } from 'react'
import { Check, Link2 } from 'lucide-react'

// Copia o link público de inscrição do evento (o curto, se houver).
export function CopyEnrollLink({ path, shortUrl }: { path: string; shortUrl: string | null }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    await navigator.clipboard.writeText(shortUrl || `${window.location.origin}${path}`).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  return (
    <button type="button" onClick={copy}
      className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white p-3 text-left text-sm font-semibold text-gray-700 hover:border-brand-300 hover:bg-brand-50/40">
      {copied ? <Check className="size-5 shrink-0 text-green-600" /> : <Link2 className="size-5 shrink-0 text-brand-600" />}
      {copied ? 'Link copiado' : 'Copiar link de inscrição'}
    </button>
  )
}
