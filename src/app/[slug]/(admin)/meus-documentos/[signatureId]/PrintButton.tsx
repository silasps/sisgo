'use client'

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="min-h-[44px] rounded-lg bg-brand-500 px-5 text-sm font-semibold text-white hover:bg-brand-600 print:hidden">
      Imprimir ou salvar em PDF
    </button>
  )
}
