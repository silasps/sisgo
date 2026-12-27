'use client'

import { useState } from 'react'
import { Copy, Check } from 'lucide-react'

// Rótulo pequeno + valor + botão de copiar (dados para colar em site de
// órgão: CPF, nº de certidão…). Sem valor, mostra "não informado".
export function CopyField({ label, display, copyValue }: { label: string; display: string | null; copyValue?: string | null }) {
  const [copied, setCopied] = useState(false)
  const value = copyValue ?? display
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[10px] uppercase tracking-wide text-gray-400">{label}</span>
      {display ? (
        <span className="flex items-center gap-0.5 min-w-0">
          <span className="text-xs font-medium text-gray-800 truncate">{display}</span>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(value ?? '')
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              } catch { /* navegador sem permissão de cópia */ }
            }}
            title={copied ? 'Copiado' : `Copiar ${label.toLowerCase()}`}
            aria-label={`Copiar ${label.toLowerCase()}`}
            className="shrink-0 p-1.5 -my-1 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-200"
          >
            {copied ? <Check className="size-3 text-green-600" aria-hidden /> : <Copy className="size-3" aria-hidden />}
          </button>
        </span>
      ) : (
        <span className="text-xs text-gray-400">não informado</span>
      )}
    </div>
  )
}
