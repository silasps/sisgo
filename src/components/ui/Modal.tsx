'use client'

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useSidebarLeftClass } from '@/components/layout/account-context'

type Props = {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  headerExtra?: React.ReactNode
  hideFooter?: boolean
  /** false pra formulários onde clicar fora por engano arrisca perder o que
   * já foi digitado — só fecha pelo X ou pelo botão de rodapé. Default true
   * (mantém o comportamento de sempre pros outros modais). */
  closeOnBackdropClick?: boolean
  /** 'xl' para ver documento/imagem grande (ex.: certidão ampliada). */
  size?: 'md' | 'xl'
  children: React.ReactNode
}

export function Modal({ open, onClose, title, subtitle, headerExtra, hideFooter, closeOnBackdropClick = true, size = 'md', children }: Props) {
  const sidebarLeftClass = useSidebarLeftClass()

  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [open])

  if (!open) return null

  // overflow-clip (com overflow-hidden de reserva): recorta igual, mas a
  // caixa não pode ser ROLADA — com hidden, o foco num campo escondido lá
  // embaixo (rádio sr-only) fazia o Safari/iPhone rolar a caixa inteira: o
  // cabeçalho sumia e metade da janela ficava em branco. Quem rola é só a
  // área do conteúdo.
  // Portal pro <body> — sem isso, um <div fixed> nascido dentro de um
  // ancestral com transform/filter (ex.: a animação de .animate-stagger,
  // que deixa um transform: translateY(0) residual mesmo parada) vira
  // "fixed" em relação a esse ancestral, não à viewport — o modal aparece
  // preso num canto da tela em vez de centralizado.
  return createPortal(
    <div className={`fixed inset-0 ${sidebarLeftClass} z-50 flex items-center justify-center p-4`} onClick={closeOnBackdropClick ? onClose : undefined}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div
        className={`relative z-10 w-full ${size === 'xl' ? 'max-w-4xl max-h-[92vh]' : 'max-w-lg max-h-[85vh]'} flex flex-col rounded-2xl bg-white shadow-2xl overflow-hidden overflow-clip animate-in slide-in-from-bottom-4 duration-200`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
          <div>
            <h2 className="text-base font-semibold text-gray-900">{title}</h2>
            {subtitle && <p className="text-xs text-gray-400 mt-0.5">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-1">
            {headerExtra}
            <button onClick={onClose} className="rounded-lg p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors">
              <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>
        <div className="overflow-y-auto flex-1">{children}</div>
        {!hideFooter && (
          <div className="border-t border-gray-100 px-5 py-3 flex-shrink-0">
            <button onClick={onClose} className="w-full rounded-xl bg-gray-100 hover:bg-gray-200 py-2.5 text-sm font-medium text-gray-600 transition-colors">
              Fechar
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
