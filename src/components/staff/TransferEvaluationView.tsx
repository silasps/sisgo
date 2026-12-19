import { averageScore, type TransferScore } from '@/lib/staff/transferEvaluation'

/**
 * Avaliação do líder que enviou a transferência (migration 185) — no card de
 * "Transferências recebidas" (ministério/escola de destino) e em /processos.
 * Fechada por padrão, com a média no resumo, pra o card não ficar enorme.
 */
export function TransferEvaluationView({ scores, report, fromName }: {
  scores: TransferScore[] | null
  report: string | null
  fromName: string
}) {
  if (!scores && !report) return null
  return (
    <details className="group rounded-lg border border-gray-200 bg-gray-50/60 text-xs">
      <summary className="flex cursor-pointer select-none items-center justify-between gap-2 px-3 py-2 font-medium text-gray-700">
        <span>Avaliação do líder de {fromName}</span>
        {scores && (
          <span className="shrink-0 rounded-full bg-white px-2 py-0.5 font-semibold text-gray-800 ring-1 ring-gray-200">
            média {averageScore(scores).toLocaleString('pt-BR')}/10
          </span>
        )}
      </summary>
      <div className="space-y-3 border-t border-gray-200 px-3 py-3">
        {scores && (
          <ul className="space-y-1.5">
            {scores.map(s => (
              <li key={s.key} className="grid grid-cols-[minmax(0,1fr)_5rem_2rem] items-center gap-2">
                <span className="truncate text-gray-600" title={s.label}>{s.label}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-gray-200" aria-hidden>
                  <span className="block h-full rounded-full bg-violet-500" style={{ width: `${s.score * 10}%` }} />
                </span>
                <span className="text-right font-semibold tabular-nums text-gray-800">{s.score}</span>
              </li>
            ))}
          </ul>
        )}
        {report && (
          <div>
            <p className="mb-0.5 font-medium text-gray-700">Sobre a pessoa</p>
            <p className="whitespace-pre-line text-gray-600">{report}</p>
          </div>
        )}
      </div>
    </details>
  )
}
