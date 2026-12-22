'use client'

import { useEffect } from 'react'
import { marcarMuralLido } from '@/lib/units/muralReadActions'

/** Marca o mural como lido quando a tela de fato aparece (ver muralReadActions). */
export function MarkMuralRead({ kind, unitId }: { kind: 'school' | 'ministry'; unitId: string }) {
  useEffect(() => {
    marcarMuralLido(kind, unitId).catch(() => {})
  }, [kind, unitId])
  return null
}
