'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, type ComponentProps, type MouseEvent, type TouchEvent, type FocusEvent } from 'react'

// Tempo que o mouse precisa ficar em cima pra contar como intenção de clique
// (passar o mouse por cima de uma lista não dispara dezenas de carregamentos).
const HOVER_INTENT_MS = 80
// Depois de pré-carregar, não repete por esse tempo (= staleTimes.static).
const REPEAT_AFTER_MS = 60_000

type Props = ComponentProps<typeof Link>

/**
 * `next/link` + pré-carregamento COMPLETO da tela na intenção do clique
 * (mouse parado em cima, dedo encostando, foco pelo teclado). O Link padrão só
 * pré-carrega o esqueleto (loading.tsx) de telas dinâmicas; aqui os dados
 * também já vêm, então o clique abre a tela praticamente na hora.
 * Prática recomendada pela doc do Next pra menus/listas com muitos links
 * (prefetch no hover em vez de tudo que aparece na tela).
 */
export default function PrefetchLink({ href, onMouseEnter, onMouseLeave, onTouchStart, onFocus, ...rest }: Props) {
  const router = useRouter()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastPrefetch = useRef(0)

  const url = typeof href === 'string' ? href : null
  const skip = !url || !url.startsWith('/') || url.startsWith('//') || url.includes('/api/')
    || !!rest.target || 'download' in rest

  function warm() {
    if (skip || Date.now() - lastPrefetch.current < REPEAT_AFTER_MS) return
    if (url!.split('#')[0] === window.location.pathname + window.location.search) return
    lastPrefetch.current = Date.now()
    router.prefetch(url!)
  }

  return (
    <Link
      href={href}
      onMouseEnter={(e: MouseEvent<HTMLAnchorElement>) => {
        if (!skip) timer.current = setTimeout(warm, HOVER_INTENT_MS)
        onMouseEnter?.(e)
      }}
      onMouseLeave={(e: MouseEvent<HTMLAnchorElement>) => {
        if (timer.current) clearTimeout(timer.current)
        onMouseLeave?.(e)
      }}
      onTouchStart={(e: TouchEvent<HTMLAnchorElement>) => { warm(); onTouchStart?.(e) }}
      onFocus={(e: FocusEvent<HTMLAnchorElement>) => { warm(); onFocus?.(e) }}
      {...rest}
    />
  )
}

export { PrefetchLink }
