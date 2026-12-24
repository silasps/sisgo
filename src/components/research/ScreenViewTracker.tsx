'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

// Conta "esta tela foi aberta" (migration 194): manda só o caminho e o ?tab=.
// O servidor tira a organização e os ids e guarda por dia e grupo de papel —
// nada de quem abriu. sendBeacon não segura a navegação nem espera resposta.
export function ScreenViewTracker() {
  const pathname = usePathname()
  const tab = useSearchParams().get('tab')
  const last = useRef<string | null>(null)

  useEffect(() => {
    const key = `${pathname}?${tab ?? ''}`
    if (last.current === key) return
    last.current = key
    const body = JSON.stringify({ path: pathname, tab })
    try {
      if (navigator.sendBeacon?.(`/api/uso/tela`, new Blob([body], { type: 'application/json' }))) return
    } catch { /* cai no fetch */ }
    fetch('/api/uso/tela', { method: 'POST', body, headers: { 'content-type': 'application/json' }, keepalive: true }).catch(() => {})
  }, [pathname, tab])

  return null
}
