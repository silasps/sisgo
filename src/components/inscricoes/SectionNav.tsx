'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useStickyHeaderHeight } from './StickyPageHeader'

export type SectionNavItem = { id: string; label: string; /** Pendência nessa seção (bolinha de alerta). */ alert?: boolean; /** Pendência principal: etiqueta destacada, sempre visível fora da faixa que desliza. */ pinned?: boolean }

// Atalho para as seções da candidatura, no cabeçalho fixo: o formulário é
// longo e muitas vezes só se quer ver uma parte (ex. Finanças). Tocar leva
// direto à seção (abrindo-a, se estiver recolhida); rolando, a seção visível
// fica marcada. Os alvos são SectionCard, que já têm scroll-margin do
// cabeçalho.
export function SectionNav({ items }: { items: SectionNavItem[] }) {
  const headerHeight = useStickyHeaderHeight()
  const [active, setActive] = useState<string | null>(items[0]?.id ?? null)
  const rowRef = useRef<HTMLElement>(null)
  const idsKey = items.map(i => i.id).join('|')
  // Depois de um toque, o chip escolhido fica travado até a rolagem suave
  // parar — senão, durante a animação (e no pouso, com diferença de poucos
  // px), a marcação caía na seção anterior.
  const lockRef = useRef(false)
  const unlockTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const ids = idsKey.split('|')
    const onScroll = () => {
      if (lockRef.current) {
        if (unlockTimer.current) clearTimeout(unlockTimer.current)
        unlockTimer.current = setTimeout(() => { lockRef.current = false }, 200)
        return
      }
      const els = ids.map(id => document.getElementById(id)).filter((el): el is HTMLElement => !!el)
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      if (els.length === 0) return
      let current = els[0].id
      for (const el of els) if (el.getBoundingClientRect().top - headerHeight <= 24) current = el.id
      // Última seção curta nunca chega ao topo — se o fim dela já está na tela, é ela.
      const last = els[els.length - 1]
      if (last.getBoundingClientRect().bottom <= window.innerHeight) current = last.id
      setActive(current)
    }
    onScroll()
    // capture: pega a rolagem de qualquer contêiner (o layout pode rolar um <main>, não a janela).
    document.addEventListener('scroll', onScroll, { passive: true, capture: true })
    return () => document.removeEventListener('scroll', onScroll, { capture: true })
  }, [idsKey, headerHeight])

  // Mantém o chip ativo visível na faixa horizontal.
  useEffect(() => {
    const row = rowRef.current
    const chip = row?.querySelector<HTMLElement>(`[data-id="${active}"]`)
    if (!row || !chip) return
    if (chip.offsetLeft < row.scrollLeft || chip.offsetLeft + chip.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollTo({ left: chip.offsetLeft - 16, behavior: 'smooth' })
    }
  }, [active])

  function go(id: string) {
    const el = document.getElementById(id)
    if (!el) return
    if (el instanceof HTMLDetailsElement) el.open = true
    lockRef.current = true
    if (unlockTimer.current) clearTimeout(unlockTimer.current)
    // Se já estava na posição (nenhum evento de rolagem), destrava sozinho.
    unlockTimer.current = setTimeout(() => { lockRef.current = false }, 1000)
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setActive(id)
  }

  if (items.length < 2) return null

  const pinned = items.filter(i => i.pinned)
  return (
    <div className="-mx-4 sm:-mx-6 mt-3 flex items-center">
    {pinned.map(i => (
      <button key={i.id} type="button" onClick={() => go(i.id)}
        className="ml-4 sm:ml-6 inline-flex min-h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-200">
        <AlertTriangle className="size-3.5" aria-hidden />
        {i.label}
      </button>
    ))}
    <nav ref={rowRef} aria-label="Seções da candidatura"
      className={`relative flex min-w-0 flex-1 gap-1.5 overflow-x-auto pr-4 sm:pr-6 scrollbar-none ${pinned.length > 0 ? 'pl-1.5' : 'pl-4 sm:pl-6'}`}>
      {items.filter(i => !i.pinned).map(i => (
        <button key={i.id} data-id={i.id} type="button" onClick={() => go(i.id)}
          className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
            active === i.id
              ? 'border-brand-200 bg-brand-50 text-brand-700'
              : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
          }`}
        >
          {i.label}
          {i.alert && <span className="ml-1.5 inline-block size-1.5 -translate-y-px rounded-full bg-amber-500 align-middle" aria-label="pendente" />}
        </button>
      ))}
    </nav>
    </div>
  )
}
