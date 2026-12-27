'use client'

import { createContext, useContext, useEffect } from 'react'

// Qual item do menu (lateral e barra de baixo) fica aceso quando o caminho
// engana: o evento mora em /escolas/<id>, mas é área própria (menu Eventos).
// A tela avisa com <ActiveArea href=".../eventos" /> e o menu acende só ele.

type ActiveAreaValue = { area: string | null; setArea: (href: string | null) => void }

export const ActiveAreaCtx = createContext<ActiveAreaValue>({ area: null, setArea: () => {} })

export function useActiveArea(): string | null {
  return useContext(ActiveAreaCtx).area
}

/** Item do menu aceso: o da área avisada pela tela; senão, pelo caminho (o próprio href ou abaixo dele). */
export function isNavActive(pathname: string, href: string, area: string | null): boolean {
  if (area) return href === area
  return pathname === href || pathname.startsWith(href + '/')
}

export function ActiveArea({ href }: { href: string }) {
  const { setArea } = useContext(ActiveAreaCtx)
  useEffect(() => {
    setArea(href)
    return () => setArea(null)
  }, [href, setArea])
  return null
}
