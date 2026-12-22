'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'

// Só atualiza se a tela ficou pelo menos isso tempo sem atualizar: olhar o
// WhatsApp por 5 segundos e voltar não precisa recarregar a tela inteira.
const MIN_INTERVAL_MS = 30_000

// Refaz o fetch dos dados do server component (router.refresh) quando a aba
// volta a ficar visível — cobre o caso comum de ficar com a tela aberta
// enquanto outra pessoa (ex.: o pastor de referência) preenche algo em outro
// lugar, sem precisar de polling constante nem realtime.
// "visibilitychange" e "focus" disparam juntos na volta: o intervalo mínimo
// também evita fazer o mesmo recarregamento duas vezes seguidas.
export function RefreshOnFocus() {
  const router = useRouter()
  const lastRefresh = useRef(Date.now())

  useEffect(() => {
    function onFocus() {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastRefresh.current < MIN_INTERVAL_MS) return
      lastRefresh.current = Date.now()
      router.refresh()
    }
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener('focus', onFocus)
    return () => {
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener('focus', onFocus)
    }
  }, [router])

  return null
}
