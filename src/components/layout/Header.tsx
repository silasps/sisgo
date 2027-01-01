'use client'

import Link from '@/components/ui/PrefetchLink'
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { ArrowLeft, ChevronRight, Menu } from 'lucide-react'
import { useBackOrigin } from '@/components/ui/BackLink'
import { autoTrail, type TrailItem } from '@/lib/navTrail'
import { AccountMenu } from './AccountMenu'
import { useAllApps } from './all-apps-context'
import { useMobileNav } from './nav-context'
import { SisgoLogo } from './Logo'
import { useBrand } from './account-context'

type HeaderProps = {
  title: string
  /** Destino do "voltar" só para quem abriu a tela direto. */
  backHref?: string
  actions?: React.ReactNode
  /** Telas "mãe" antes do título. Sem isso, sai do endereço (lib/navTrail);
   *  passe [] para não mostrar. */
  trail?: TrailItem[]
}

export function Header({ title, backHref, actions, trail }: HeaderProps) {
  const { logoUrl } = useBrand()
  const pathname = usePathname()
  // "Você está aqui" (princípio 3): a trilha no computador, e a seta de
  // voltar, que leva para onde a pessoa estava (lib/backStack). Quem abriu a
  // tela direto vai para `backHref` ou para a tela "mãe" mais próxima.
  const crumbs = trail ?? autoTrail(pathname)
  const origin = useBackOrigin()
  const back = origin ?? backHref ?? crumbs[crumbs.length - 1]?.href

  // O <title> da aba/PWA ficava sempre fixo em "SISGO" — sem pista de onde
  // a pessoa está ao alternar entre telas ou trocar de app. Esse Header é
  // renderizado por quase toda página do admin com o título certo da seção,
  // então é o lugar mais barato de refletir isso no documento também.
  useEffect(() => {
    document.title = title ? `${title} · SISGO` : 'SISGO'
  }, [title])

  return (
    <header className="h-16 shrink-0 border-b border-dark-800 bg-dark-950 flex items-center justify-between px-4 md:px-6 sticky top-0 z-10 print:hidden">
      <div className="flex items-center gap-3 min-w-0">
        <MenuButton />
        <span className="flex shrink-0 items-center h-8">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo tem proporção variável por organização; largura livre preserva o aspecto
            <img src={logoUrl} alt="Logo" className="h-full w-auto max-w-[140px] object-contain" />
          ) : (
            // Marca padrão do sisgo — usada até a organização configurar seu
            // próprio logo em Configurações. Não deve ser específica de
            // nenhuma organização (o sistema é multi-tenant).
            <SisgoLogo size={26} />
          )}
        </span>
        {back && (
          <Link
            href={back}
            className="p-1.5 -ml-1.5 rounded-lg text-dark-muted hover:text-white hover:bg-white/10 transition-colors shrink-0"
            aria-label="Voltar"
          >
            <ArrowLeft className="size-5" />
          </Link>
        )}
        {crumbs.length > 0 && (
          <nav aria-label="Você está aqui" className="hidden md:flex items-center gap-1 min-w-0 shrink text-sm">
            {crumbs.map((c) => (
              <span key={c.href} className="flex items-center gap-1 min-w-0">
                <Link href={c.href} className="truncate max-w-[12rem] rounded px-1 py-0.5 text-dark-muted hover:text-white hover:bg-white/10 transition-colors">
                  {c.label}
                </Link>
                <ChevronRight size={14} className="shrink-0 text-dark-muted/70" aria-hidden />
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-lg font-semibold text-white truncate">{title}</h1>
      </div>
      <div className="flex items-center gap-2 ml-2 min-w-0">
        {actions && (
          <div className="flex items-center gap-2 min-w-0 overflow-x-auto scrollbar-none">
            {actions}
          </div>
        )}
        <div className="flex items-center gap-2 shrink-0">
          <AccountMenu />
        </div>
      </div>
    </header>
  )
}

/** Botão de navegação, antes da logo — só em telas pequenas (sem a barra
 * lateral fixa), pra abrir o menu deslizante. Em telas grandes a barra
 * lateral já fica visível e tem seu próprio gatilho ("Pesquisar menus…"). */
function MenuButton() {
  const { items } = useAllApps()
  const { openNav } = useMobileNav()

  if (items.length === 0) return null

  return (
    <button
      onClick={openNav}
      className="md:hidden w-8 h-8 rounded-full flex items-center justify-center text-dark-muted hover:bg-white/10 hover:text-white transition-colors shrink-0"
      aria-label="Menu"
    >
      <Menu size={18} />
    </button>
  )
}

export function BtnPrimary({
  children,
  onClick,
  type = 'button',
  disabled,
}: {
  children: React.ReactNode
  onClick?: () => void
  type?: 'button' | 'submit'
  disabled?: boolean
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
    >
      {children}
    </button>
  )
}

export function BtnSecondary({
  children,
  onClick,
}: {
  children: React.ReactNode
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="px-4 py-2 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 transition-colors whitespace-nowrap"
    >
      {children}
    </button>
  )
}
