'use client'

// Seções do Resumo como "páginas": tocar numa etiqueta mostra só aquela
// parte (bom no celular, numa reunião); "Tudo" mostra o resumo inteiro. Na
// impressão / PDF sai tudo, com as partes recolhidas abertas.

import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Printer } from 'lucide-react'

export type ResumoSection = { id: string; label: string; badge?: string | null; content: React.ReactNode }

export function ResumoPages({ sections }: { sections: ResumoSection[] }) {
  const [active, setActive] = useState('tudo')

  useEffect(() => {
    const fromHash = window.location.hash.slice(1)
    if (fromHash && sections.some(s => s.id === fromHash)) setActive(fromHash)
    const openAll = () => document.querySelectorAll('details').forEach(d => { d.open = true })
    window.addEventListener('beforeprint', openAll)
    return () => window.removeEventListener('beforeprint', openAll)
  }, [sections])

  function go(id: string) {
    setActive(id)
    history.replaceState(null, '', id === 'tudo' ? window.location.pathname + window.location.search : `#${id}`)
    document.getElementById('resumo-topo')?.scrollIntoView({ block: 'start' })
  }

  const index = sections.findIndex(s => s.id === active)
  const prev = index > 0 ? sections[index - 1] : null
  const next = index >= 0 && index < sections.length - 1 ? sections[index + 1] : null

  return (
    <div id="resumo-topo" className="scroll-mt-4">
      <div className="mb-4 flex items-center gap-2 print:hidden">
        <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1 scrollbar-none" role="tablist" aria-label="Seções do resumo">
          {[{ id: 'tudo', label: 'Tudo', badge: null as string | null | undefined }, ...sections].map(s => (
            <button key={s.id} type="button" role="tab" aria-selected={active === s.id} onClick={() => go(s.id)}
              className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                active === s.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
              }`}>
              {s.label}
              {s.badge && (
                <span className={`rounded-full px-1.5 text-[10px] font-semibold ${active === s.id ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'}`}>{s.badge}</span>
              )}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => window.print()}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50"
          title="Imprimir ou salvar em PDF">
          <Printer className="size-4" aria-hidden />
          <span className="hidden sm:inline">Imprimir / salvar PDF</span>
        </button>
      </div>

      {sections.map(s => (
        <section key={s.id} id={s.id} aria-label={s.label}
          className={`mb-4 break-inside-avoid-page ${active === 'tudo' || active === s.id ? '' : 'hidden'} print:block`}>
          {s.content}
        </section>
      ))}

      {active !== 'tudo' && (
        <div className="flex items-center justify-between gap-2 print:hidden">
          {prev ? (
            <button type="button" onClick={() => go(prev.id)} className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3 text-sm text-gray-700 hover:bg-gray-100">
              <ChevronLeft className="size-4" aria-hidden /> {prev.label}
            </button>
          ) : <span />}
          {next ? (
            <button type="button" onClick={() => go(next.id)} className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3 text-sm font-medium text-brand-700 hover:bg-brand-50">
              {next.label} <ChevronRight className="size-4" aria-hidden />
            </button>
          ) : <span />}
        </div>
      )}
    </div>
  )
}
