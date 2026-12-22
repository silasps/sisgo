import { Children } from 'react'
import Link from '@/components/ui/PrefetchLink'
import type { LucideIcon } from 'lucide-react'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'

// Blocos visuais compartilhados entre o dashboard (page.tsx) e os painéis de
// área (areas.tsx) — ficam num módulo à parte porque page.tsx não pode
// exportar nada além do componente da página.

const colorMap = {
  blue:   { bg: 'bg-blue-50',    icon: 'text-blue-500',   num: 'text-blue-700',   label: 'text-blue-500', dot: 'bg-blue-500'   },
  green:  { bg: 'bg-green-50',   icon: 'text-green-500',  num: 'text-green-700',  label: 'text-green-500', dot: 'bg-green-500'  },
  purple: { bg: 'bg-purple-50',  icon: 'text-purple-500', num: 'text-purple-700', label: 'text-purple-500', dot: 'bg-purple-500' },
  orange: { bg: 'bg-brand-50',   icon: 'text-brand-500',  num: 'text-brand-700',  label: 'text-brand-500', dot: 'bg-brand-500'  },
  pink:   { bg: 'bg-pink-50',    icon: 'text-pink-500',   num: 'text-pink-700',   label: 'text-pink-500', dot: 'bg-pink-500'   },
  teal:   { bg: 'bg-teal-50',    icon: 'text-teal-500',   num: 'text-teal-700',   label: 'text-teal-500', dot: 'bg-teal-500'   },
}

/** Selinho no canto do quadrado (ex.: "3 em inscrição"), com detalhe ao
 * passar o mouse. No toque não há hover: tocar leva direto ao `href`. */
export type StatNote = {
  text: string
  href: string
  title: string
  details: Array<{ label: string; value: number; /** a próxima ação é de quem está vendo */ mine?: boolean }>
}

export function StatCard({ label, value, icon: Icon, href, color, note }: {
  label: string; value: number; icon: LucideIcon; href: string; color: keyof typeof colorMap
  note?: StatNote | null
}) {
  const c = colorMap[color]
  const tile = (
    <Link
      href={href}
      title={note ? undefined : label}
      className={`stat-card ${c.bg} h-full rounded-xl p-2.5 flex items-center gap-2.5 min-w-0 transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 active:shadow-sm`}
    >
      <Icon className={`size-5 shrink-0 ${c.icon}`} />
      <div className="min-w-0">
        <p className={`stat-card-value text-xl font-bold leading-none ${c.num}`}><AnimatedNumber value={value} /></p>
        <p className={`stat-card-label text-[11px] font-semibold uppercase tracking-wide truncate ${c.label}`}>{label}</p>
      </div>
    </Link>
  )
  if (!note) return tile

  // Selinho fora do <Link> do quadrado (link dentro de link não vale), por
  // cima dele no canto superior direito.
  return (
    <div className="relative min-w-0">
      {tile}
      {/* Na borda de cima (selo de notificação) pra não cobrir o número em
          quadrado estreito; ao lado do banner (quadrados altos) desce pra
          dentro do quadrado — ver .stat-note em globals.css. */}
      <div className="stat-note group/note absolute -top-2.5 right-2 z-10">
        <Link
          href={note.href}
          className={`inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold shadow-sm ring-1 ring-black/5 transition-colors hover:bg-white ${c.num}`}
        >
          <span className="relative flex size-1.5">
            <span className={`absolute inline-flex h-full w-full rounded-full opacity-60 motion-safe:animate-ping ${c.dot}`} />
            <span className={`relative inline-flex size-1.5 rounded-full ${c.dot}`} />
          </span>
          {note.text}
        </Link>
        <div className="pointer-events-none absolute right-0 top-full z-20 mt-1.5 hidden w-60 rounded-lg border border-gray-200 bg-white p-3 text-xs shadow-lg group-hover/note:block">
          <p className="mb-2 font-semibold text-gray-800">{note.title}</p>
          <ul className="space-y-1">
            {note.details.map(d => (
              <li key={d.label} className="flex items-center justify-between gap-3">
                <span className="text-gray-600">
                  {d.label}
                  {d.mine && <span className="ml-1 rounded bg-amber-100 px-1 py-px text-[10px] font-semibold text-amber-800">com você</span>}
                </span>
                <span className="font-semibold tabular-nums text-gray-900">{d.value}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 border-t border-gray-100 pt-2 text-[11px] text-gray-400">Clique para ver a lista</p>
        </div>
      </div>
    </div>
  )
}

// Colunas da faixa de números quando ocupa a largura toda (sem banner ao
// lado). Ao lado do banner, no computador, quem manda é o CSS de
// `.home-summary[data-beside]` em globals.css (quadrados em 2–3 colunas).
const STAT_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6',
}

/**
 * Quadro "Resumo" da Início: os números principais da área/papel da pessoa.
 * No computador, com anúncios, fica ao lado do banner (ver HomeTopRow);
 * sem anúncios, ocupa a linha toda.
 */
export function StatSummary({ title = 'Resumo', subtitle, children }: {
  title?: string; subtitle?: string; children: React.ReactNode
}) {
  const count = Children.toArray(children).length
  return (
    <div className="bg-white rounded-xl border border-gray-200 flex flex-col">
      <div className="flex items-baseline justify-between gap-2 px-4 py-3 border-b border-gray-100">
        <h3 className="text-sm font-semibold text-gray-700">{title}</h3>
        {subtitle && <p className="text-xs text-gray-400 truncate">{subtitle}</p>}
      </div>
      <div className="p-3 flex-1 flex flex-col">
        <div data-count={count} className={`stat-grid grid gap-3 animate-stagger ${STAT_COLS[count] ?? STAT_COLS[6]}`}>
          {children}
        </div>
      </div>
    </div>
  )
}

export function SectionCard({ title, children, badge, href, linkLabel }: {
  title: string; children: React.ReactNode; badge?: number; href?: string; linkLabel?: string
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-gray-700">{title}</h3>
          {badge !== undefined && badge > 0 && (
            <span className="text-xs font-bold bg-red-100 text-red-700 px-1.5 py-0.5 rounded-full leading-none">{badge}</span>
          )}
        </div>
        {href && linkLabel && (
          <Link href={href} className="text-xs text-brand-600 hover:underline font-medium">{linkLabel} →</Link>
        )}
      </div>
      <div className="p-4 flex-1">{children}</div>
    </div>
  )
}

export function EmptyState({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-6 gap-2 text-gray-400">
      <Icon className="size-8 opacity-40" />
      <p className="text-sm">{label}</p>
    </div>
  )
}
