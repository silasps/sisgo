import Link from '@/components/ui/PrefetchLink'
import { PipelineStepper } from '@/components/inscricoes/PipelineStepper'
import type { UnitCandidate } from '@/lib/staff/unitCandidates'

// "Candidatos em andamento" no Quadro de Obreiros (escola e ministério) — só
// acompanhamento: as ações do processo seletivo (contato, formulário,
// recomendações, aprovação) continuam em /inscricoes, pra onde cada linha
// leva já com o card destacado.
export function UnitCandidatesCard({ candidates, unitLabel, inscricoesHref }: {
  candidates: UnitCandidate[]
  unitLabel: string
  inscricoesHref: string
}) {
  return (
    <div id="candidatos-em-andamento" className="bg-white rounded-xl border border-orange-200 p-5">
      <div className="flex items-start justify-between gap-3 mb-1">
        <h2 className="text-sm font-semibold text-orange-800">
          Candidatos em andamento
          <span className="ml-2 text-xs bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full">{candidates.length}</span>
        </h2>
        <Link href={inscricoesHref} className="shrink-0 text-xs font-semibold text-orange-700 hover:underline whitespace-nowrap">
          Abrir Inscrições →
        </Link>
      </div>
      <p className="text-xs text-gray-400 mb-3">
        Quem se inscreveu para servir em {unitLabel} e ainda está no processo seletivo. Toque no nome para ver e agir em Inscrições.
      </p>
      {candidates.length === 0 ? (
        <p className="text-xs text-gray-400">Ninguém em processo no momento — quem responder ao link de inscrição aparece aqui.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {candidates.map(c => (
            <li key={c.id}>
              <Link href={c.href} className="-mx-2 block rounded-lg px-2 py-2.5 transition-colors hover:bg-orange-50/60">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-sm font-medium text-gray-900">{c.name}</p>
                  <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${c.kind === 'pre_inscricao' ? 'bg-orange-50 text-orange-700' : 'bg-amber-50 text-amber-700'}`}>
                    {c.kind === 'pre_inscricao' ? 'Pré-inscrição' : 'Candidatura'}
                  </span>
                  {c.statusLabel && (
                    <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-yellow-100 text-yellow-700">{c.statusLabel}</span>
                  )}
                  {c.directInvite && (
                    <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-violet-50 text-violet-700">Convite direto</span>
                  )}
                  <span className="ml-auto text-xs text-gray-400 tabular-nums">
                    {c.daysOpen === 0 ? 'hoje' : c.daysOpen === 1 ? 'há 1 dia' : `há ${c.daysOpen} dias`}
                  </span>
                </div>
                <div className="mt-1">
                  <PipelineStepper stages={c.stages} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
