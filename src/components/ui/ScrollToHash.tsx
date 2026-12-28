'use client'

import { useEffect } from 'react'

// Leva direto pra seção do link (ex. "#antecedentes" vindo do "Detalhes →" do
// card em /inscricoes) e destaca por um instante, pra pessoa já cair no lugar
// da ação. O scroll nativo do Next pelo hash não acontece quando a tela passa
// antes pelo skeleton (loading.tsx): a seção ainda não existia naquela hora.
//
// priorityId: pendência principal da tela. Existindo, a tela sempre abre nela,
// mesmo com outro "#" no link ou recarregando no meio da página.
export function ScrollToHash({ priorityId }: { priorityId?: string } = {}) {
  useEffect(() => {
    const id = priorityId ?? decodeURIComponent(window.location.hash.slice(1))
    if (!id) return
    // Sem isto o navegador devolve a rolagem de antes ao recarregar.
    const previousRestoration = window.history.scrollRestoration
    if (priorityId) window.history.scrollRestoration = 'manual'
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(id)
      if (!el) return
      if (el instanceof HTMLDetailsElement) el.open = true
      el.scrollIntoView({ block: 'start' })
      el.classList.add('ring-2', 'ring-indigo-300', 'transition-shadow')
      window.setTimeout(() => el.classList.remove('ring-2', 'ring-indigo-300'), 1800)
    })
    return () => {
      cancelAnimationFrame(frame)
      window.history.scrollRestoration = previousRestoration
    }
  }, [priorityId])
  return null
}
