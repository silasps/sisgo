'use client'

import Link from '@/components/ui/PrefetchLink'

export function PrintBar({ backHref }: { backHref: string }) {
  return (
    <div className="print:hidden sticky top-0 z-10 bg-white/90 backdrop-blur border-b border-gray-200 px-4 py-3 flex flex-wrap items-center gap-3">
      <Link href={backHref} className="px-4 py-2 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">← Voltar</Link>
      <button type="button" onClick={() => window.print()} className="px-4 py-2 bg-brand-500 text-white text-sm font-semibold rounded-lg hover:bg-brand-600">
        Imprimir / Salvar PDF
      </button>
      <p className="text-xs text-gray-500">Folha A4 deitada. No diálogo de impressão, escolha &quot;Salvar como PDF&quot; e ative &quot;Gráficos de fundo&quot;.</p>
    </div>
  )
}
