import { type LucideIcon } from 'lucide-react'
import Link from '@/components/ui/PrefetchLink'

type Props = {
  icon?: LucideIcon
  /** O que está vazio, em palavras do dia a dia ("Nenhum participante ainda"). */
  title: string
  /** Por que está vazio e o que fazer (princípio 7, CLAUDE.md). */
  description?: React.ReactNode
  /** O próximo passo: leva para onde se resolve. */
  cta?: {
    label: string
    href?: string
    onClick?: () => void
  }
  /** Dentro de um cartão/seção: sem moldura própria e com menos espaço. */
  compact?: boolean
}

/**
 * Tela vazia que explica (princípio 7): diz por que está vazio e o próximo
 * passo, com link. Use no lugar de um "Nenhum…" solto.
 */
export function EmptyState({ icon: Icon, title, description, cta, compact = false }: Props) {
  return (
    <div className={compact
      ? 'py-6 px-4 text-center flex flex-col items-center gap-2'
      : 'bg-white rounded-xl border border-dashed border-gray-300 p-8 sm:p-10 text-center flex flex-col items-center gap-3'}>
      {Icon && (
        <div className="p-3 rounded-full bg-gray-50">
          <Icon size={24} className="text-gray-400" aria-hidden />
        </div>
      )}
      <p className="text-gray-700 font-medium text-sm">{title}</p>
      {description && (
        <p className="text-gray-500 text-sm max-w-sm">{description}</p>
      )}
      {cta && (
        cta.href ? (
          <Link
            href={cta.href}
            className="mt-1 inline-flex min-h-[40px] items-center rounded-lg bg-brand-50 px-4 text-sm font-medium text-brand-700 hover:bg-brand-100 transition-colors"
          >
            {cta.label} →
          </Link>
        ) : (
          <button
            type="button"
            onClick={cta.onClick}
            className="mt-1 inline-flex min-h-[40px] items-center rounded-lg bg-brand-50 px-4 text-sm font-medium text-brand-700 hover:bg-brand-100 transition-colors"
          >
            {cta.label} →
          </button>
        )
      )}
    </div>
  )
}
