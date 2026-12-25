// Peças da história da pessoa (linha do tempo e movimentações entre
// unidades), usadas na aba Histórico e no Resumo do DH.
import Link from '@/components/ui/PrefetchLink'
import { ProcessMoveTypeTag, ProcessStatusBadge, processPeriodText } from '@/components/processos/ProcessosCard'
import type { ProcessItem } from '@/lib/processes'
import { fmtTimelineDate, type TimelineEntry, type TimelineTone } from '@/lib/staff/movementHistory'

const fmtDate = (v: string) => new Date(v).toLocaleDateString('pt-BR')

// Toda movimentação da pessoa entre escolas/ministérios: pedidos de obreiro
// (staff_loans) e transferências pedidas pelo líder atual (ministry_transfers)
// — ver lib/processes.ts.
export function MoveItem({ item }: { item: ProcessItem }) {
  const period = processPeriodText(item)
  const done = item.status === 'aprovado' || item.status === 'efetivado'
  return (
    <div className="px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-gray-900">
          {item.from.name} <span className="text-gray-400">→</span> {item.to.name}
        </p>
        <ProcessStatusBadge item={item} className="shrink-0" />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <ProcessMoveTypeTag moveType={item.moveType} />
        <span className="text-xs text-gray-400">
          {item.kind === 'emprestimo' ? 'Pedido' : 'Enviado'} por {item.requesterName} em {fmtDate(item.createdAt)}
        </span>
      </div>
      {period && <p className="text-xs text-gray-500 mt-1">Período: {period}</p>}
      {item.role && <p className="text-xs text-gray-500 mt-1">Função no destino: {item.role}</p>}
      {item.reason && <p className="text-sm text-gray-600 mt-2">{item.reason}</p>}
      {item.leaderNotes && (
        <p className="text-xs text-gray-500 mt-2">
          <span className="font-medium text-gray-600">{item.kind === 'emprestimo' ? 'Nota do líder atual' : 'Nota do líder de destino'}:</span> {item.leaderNotes}
        </p>
      )}
      {item.dhNotes && (
        <p className="text-xs text-gray-500 mt-1"><span className="font-medium text-gray-600">Nota do DH:</span> {item.dhNotes}</p>
      )}
      {done && <p className="text-xs text-green-600 mt-1">Efetivado em {fmtDate(item.updatedAt)}</p>}
    </div>
  )
}

const DOT: Record<TimelineTone, string> = {
  green: 'bg-emerald-500', blue: 'bg-sky-500', violet: 'bg-violet-500', amber: 'bg-amber-500',
  orange: 'bg-orange-500', red: 'bg-red-500', gray: 'bg-gray-300',
}

export function TimelineItem({ entry }: { entry: TimelineEntry }) {
  return (
    <li className="relative pl-6">
      <span className={`absolute left-0 top-1.5 size-2.5 rounded-full ring-4 ring-white ${DOT[entry.tone]}`} />
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm font-medium text-gray-900">
          {entry.href ? <Link href={entry.href} className="hover:underline">{entry.title}</Link> : entry.title}
        </p>
        <span className="text-xs text-gray-400">{fmtTimelineDate(entry.at)}</span>
      </div>
      {entry.detail && <p className="text-xs text-gray-500 mt-0.5">{entry.detail}</p>}
      {!!entry.children?.length && (
        <ul className="mt-1 space-y-0.5 text-xs text-gray-500">
          {entry.children.map((c, i) => <li key={i}>· {c.title}</li>)}
        </ul>
      )}
    </li>
  )
}

