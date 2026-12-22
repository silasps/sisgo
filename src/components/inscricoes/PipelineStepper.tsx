'use client'

import Link, { useLinkStatus } from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import type { Stage } from './pipelineStages'

// "Detalhes →" vira "Carregando…" com spinner enquanto a tela de detalhes
// carrega — antes era um <a> comum e o clique parecia não ter feito nada.
function DetalhesLabel() {
  const { pending } = useLinkStatus()
  return (
    <span className="inline-flex items-center gap-1 text-indigo-600 text-xs font-semibold underline-offset-2 group-hover:underline whitespace-nowrap">
      {pending ? <><Loader2 className="size-3 animate-spin" aria-hidden /> Carregando…</> : 'Detalhes →'}
    </span>
  )
}

export function PipelineStepper({ stages, href, size = 'sm' }: { stages: Stage[]; href?: string; size?: 'sm' | 'md' }) {
  const router = useRouter()
  const total = stages.length
  const doneCount = stages.filter(s => s.status === 'done').length
  const currentIndex = stages.findIndex(s => s.status === 'current')
  const current = currentIndex === -1 ? undefined : stages[currentIndex]
  const textClass = size === 'md' ? 'text-sm font-medium text-gray-700' : 'text-xs text-gray-500'
  const dotClass = size === 'md' ? 'h-2 w-5' : 'h-1.5 w-4'
  // A última etapa costuma ser um rótulo de estado concluído (ex. "Aprovado")
  // — quando ela é a "atual" (ainda não alcançada), dizer só o nome dela dá a
  // entender que já aconteceu. "Aguardando X" deixa claro que é o próximo
  // passo, não um fato consumado.
  const isLastPending = currentIndex === total - 1

  const content = (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 ${textClass}`}>
      <div className="flex gap-0.5 shrink-0">
        {stages.map((s, i) => (
          <span
            key={i}
            title={s.label}
            className={`${dotClass} rounded-full ${
              s.status === 'done' ? 'bg-green-500' : s.status === 'current' ? 'bg-indigo-500' : 'bg-gray-200'
            }`}
          />
        ))}
      </div>
      <span className="whitespace-nowrap">
        {!current
          ? `${doneCount}/${total} etapas concluídas`
          : isLastPending
          ? `${doneCount}/${total} etapas concluídas · falta: ${current.label}`
          : `Etapa ${doneCount + 1} de ${total} · ${current.label}`}
      </span>
    </div>
  )

  if (!href) return content
  return (
    <Link
      href={href}
      // Carrega a tela de detalhes já na intenção do clique (mouse em cima /
      // dedo encostando): quando o clique chega, boa parte já veio.
      onMouseEnter={() => router.prefetch(href)}
      onTouchStart={() => router.prefetch(href)}
      onClick={e => e.stopPropagation()}
      className="group flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 hover:opacity-80 transition-opacity"
      title="Ver e gerenciar esta etapa"
    >
      {content}
      <DetalhesLabel />
    </Link>
  )
}
