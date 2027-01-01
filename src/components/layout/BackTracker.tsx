'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { recordVisit, type Move } from '@/lib/backStack'

/** Anota o caminho da pessoa para o "voltar" (lib/backStack). Um só, no
 *  layout do admin. Menus marcam `data-nav-menu` e recomeçam o caminho. */
export function BackTracker() {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const move = useRef<Move | 'history'>('link')

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target : null
      move.current = el?.closest('a') && el.closest('[data-nav-menu]') ? 'menu' : 'link'
    }
    const onSubmit = () => { move.current = 'submit' }
    const onPop = () => { move.current = 'history' }
    document.addEventListener('click', onClick, true)
    document.addEventListener('submit', onSubmit, true)
    window.addEventListener('popstate', onPop, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('submit', onSubmit, true)
      window.removeEventListener('popstate', onPop, true)
    }
  }, [])

  // Antes de pintar, para a seta já nascer com o destino certo.
  useLayoutEffect(() => {
    recordVisit(pathname + (search ? `?${search}` : ''), move.current)
    move.current = 'link'
  }, [pathname, search])

  return null
}
