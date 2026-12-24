'use client'

import { useStickyHeaderHeight } from './StickyPageHeader'

export function SectionCard({ id, title, headerAction, stickyTop, children }: {
  id?: string
  title: string
  /** Altura do cabeçalho fixo da página, quando ela não usa StickyPageHeader. */
  stickyTop?: number
  /** Botão no cabeçalho (ex.: lápis de editar). Clicar nele não abre/fecha a seção. */
  headerAction?: React.ReactNode
  children: React.ReactNode
}) {
  const contextHeight = useStickyHeaderHeight()
  const headerHeight = stickyTop ?? contextHeight

  return (
    <details id={id} className="group bg-white rounded-xl border border-gray-200" style={{ scrollMarginTop: headerHeight }} open>
      <summary
        className="flex items-center justify-between gap-3 px-5 py-4 cursor-pointer select-none list-none hover:bg-gray-50 sticky z-[5] bg-white rounded-t-xl group-open:border-b group-open:border-gray-100"
        style={{ top: headerHeight }}
      >
        <h3 className="font-semibold text-gray-900 text-sm">{title}</h3>
        <div className="flex items-center gap-3">
          {headerAction && (
            <span onClick={e => e.preventDefault()} className="cursor-default">{headerAction}</span>
          )}
          <span className="text-gray-400 text-xs transition-transform group-open:rotate-180">▼</span>
        </div>
      </summary>
      <div className="px-5 pb-5">
        {children}
      </div>
    </details>
  )
}
