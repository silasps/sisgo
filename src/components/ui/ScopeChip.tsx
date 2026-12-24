import { X } from 'lucide-react'
import Link from '@/components/ui/PrefetchLink'

/**
 * "O contexto vai junto" (princípio 2, CLAUDE.md): quem chega numa lista
 * geral vindo de dentro de uma unidade/turma vê só o dela, com esta etiqueta
 * dizendo o recorte e um jeito de ver tudo. O nome leva de volta à unidade.
 * Filtros na URL: ?unidade=escola:<id> | ministerio:<id>, ?turma=<id>.
 */
export function ScopeChip({ label, backHref, clearHref, clearLabel = 'Ver todos' }: {
  label: string
  /** Volta para a unidade de onde a pessoa veio. */
  backHref?: string
  /** A mesma lista sem o filtro. */
  clearHref: string
  clearLabel?: string
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50/60 px-3 py-2 text-sm">
      <span className="text-brand-800">
        Mostrando só:{' '}
        {backHref
          ? <Link href={backHref} className="font-semibold underline-offset-2 hover:underline" title="Voltar para lá">{label}</Link>
          : <span className="font-semibold">{label}</span>}
      </span>
      <Link href={clearHref} className="ml-auto inline-flex min-h-[28px] items-center gap-1 rounded-full border border-brand-200 bg-white px-3 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-100">
        <X size={12} aria-hidden /> {clearLabel}
      </Link>
    </div>
  )
}
