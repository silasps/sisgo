'use client'

import { useState } from 'react'
import { Check, Link2 } from 'lucide-react'

// Copia um link do sistema (o curto, se houver). Padrão: o link público de
// inscrição do evento; `label` troca o texto (ex.: link do teste de navegação).
export function CopyEnrollLink({ path, shortUrl, label = 'Copiar link de inscrição' }: { path: string; shortUrl: string | null; label?: string }) {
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
      {copied ? 'Link copiado' : label}
    </button>
  )
}
