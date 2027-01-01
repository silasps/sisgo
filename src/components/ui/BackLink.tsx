'use client'

import { useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { placeOf, readOrigin, subscribeBack } from '@/lib/backStack'

/** De onde a pessoa veio nesta aba; null se abriu a tela direto. */
export function useBackOrigin(): string | null {
  const pathname = usePathname()
  return useSyncExternalStore(subscribeBack, () => readOrigin(pathname), () => null)
}

/**
 * "Voltar" de telas sem o `Header`: leva para onde a pessoa estava. `href` e
 * `children` valem quando ela abriu a tela direto ou veio desse mesmo lugar;
 * vindo de outro, o texto vira "← Voltar".
 */
export function BackLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  const origin = useBackOrigin()
  const samePlace = !origin || placeOf(origin.split('?')[0]) === placeOf(href.split(/[?#]/)[0])
  return <Link href={origin ?? href} className={className}>{samePlace ? children : '← Voltar'}</Link>
}
