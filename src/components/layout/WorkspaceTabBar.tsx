'use client'

import Link from '@/components/ui/PrefetchLink'
import { usePathname } from 'next/navigation'
import { ArrowLeftRight, MessageCircle, Users, LayoutDashboard, Settings, Smile, Kanban, GraduationCap, ChartPie, BookOpen, QrCode, ClipboardList, CalendarCheck, FileText, IdCard, Wallet, BedDouble, HeartPulse, History, KeyRound, UtensilsCrossed, Package, ChefHat, Wrench, Receipt, FileMinus, BarChart3, Table2 } from 'lucide-react'

const ICON_MAP = {
  chat: MessageCircle,
  equipe: Users,
  geral: LayoutDashboard,
  configuracoes: Settings,
  pesquisa: Smile,
  tarefas: Kanban,
  alunos: GraduationCap,
  balanco: ChartPie,
  turmas: BookOpen,
  checkin: QrCode,
  inscricoes: ClipboardList,
  presencas: CalendarCheck,
  formulario: FileText,
  carteirinha: IdCard,
  financeiro: Wallet,
  hospedagem: BedDouble,
  saude: HeartPulse,
  historico: History,
  resumo: ClipboardList,
  acesso: KeyRound,
  refeicoes: UtensilsCrossed,
  estoque: Package,
  receitas: ChefHat,
  solicitacoes: Wrench,
  cobrancas: Receipt,
  repasses: ArrowLeftRight,
  contas: FileMinus,
  relatorios: BarChart3,
  tabela: Table2,
}

type Tab = { href: string; label: string; icon?: keyof typeof ICON_MAP; alsoMatches?: string[] }

/**
 * Abas de uma área (escola, ministério, pessoa, turma). `variant="sub"`: o
 * segundo nível (ex.: a turma dentro da escola) — menor, pra não competir
 * com as abas da área. Uma aba pode apontar pra outra tela do sistema
 * (ex.: Inscrições já filtrada): reaproveita a tela em vez de duplicar.
 */
export function WorkspaceTabBar({ tabs, variant = 'main', title, hideUnder }: {
  tabs: Tab[]; variant?: 'main' | 'sub'; title?: string
  /** Some abaixo deste caminho (ex.: dentro da edição de um evento, que tem as abas dela). */
  hideUnder?: string
}) {
  const pathname = usePathname()
  if (hideUnder && pathname.startsWith(hideUnder)) return null

  // Só um ganha o destaque: pega o href (próprio ou de alsoMatches) mais
  // específico (mais longo) que bate com o caminho atual — em vez de cada
  // aba decidir sozinha se está ativa, o que deixava margem pra mais de uma
  // "achar" que bate (ex.: Geral, cujo href é prefixo de todos os outros).
  let activeIndex = -1
  let bestLen = -1
  tabs.forEach((tab, i) => {
    const candidates = i === 0 ? [tab.href] : [tab.href, ...(tab.alsoMatches ?? [])]
    for (const href of candidates) {
      const matches = i === 0 ? (pathname === href || pathname === href + '/') : pathname.startsWith(href)
      if (matches && href.length > bestLen) {
        bestLen = href.length
        activeIndex = i
      }
    }
  })

  if (variant === 'sub') {
    return (
      <nav className="flex w-full min-w-0 shrink-0 items-center gap-1 overflow-x-auto border-b border-gray-100 bg-gray-50/80 px-4 py-1.5 md:px-6 scrollbar-none print:hidden">
        {title && <span className="mr-2 shrink-0 max-w-[40vw] truncate text-xs font-semibold text-gray-700" title={title}>{title}</span>}
        {tabs.map((tab, i) => {
          const active = i === activeIndex
          const Icon = tab.icon ? ICON_MAP[tab.icon] : undefined
          return (
            <Link key={tab.href} href={tab.href} prefetch={false} aria-current={active ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                active ? 'bg-white text-brand-700 shadow-sm ring-1 ring-gray-200' : 'text-gray-500 hover:bg-white hover:text-gray-800'
              }`}>
              {Icon && <Icon size={13} aria-hidden />}
              {tab.label}
            </Link>
          )
        })}
      </nav>
    )
  }

  return (
    <nav className="flex w-full min-w-0 shrink-0 gap-1 overflow-x-auto border-b border-gray-200 bg-white px-4 md:px-6 scrollbar-none">
      {tabs.map((tab, i) => {
        const active = i === activeIndex
        const Icon = tab.icon ? ICON_MAP[tab.icon] : undefined
        return (
          <Link
            key={tab.href}
            href={tab.href}
            prefetch={false}
            aria-current={active ? 'page' : undefined}
            className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
              active
                ? 'border-brand-500 text-brand-600'
                : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'
            }`}
          >
            {Icon && <Icon size={15} aria-hidden />}
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
