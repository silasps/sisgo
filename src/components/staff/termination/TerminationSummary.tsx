import type { TerminationRequest } from '@/lib/staff/termination'
import { AGREES_LABEL } from '@/lib/staff/terminationPolicy'

const fmtDateTime = (d: string) =>
  new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
const fmtDate = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('pt-BR')

// Respostas do formulário de desligamento + OK do líder (sem dependência de
// cliente — usado em Minha conta, Quadro de Obreiros, ficha da pessoa e termo).
export function TerminationSummary({ req, showLeader = true }: { req: TerminationRequest; showLeader?: boolean }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {req.kind !== 'definitivo' && (
        <>
          <dt className="text-gray-400">Tipo</dt>
          <dd className="font-medium text-gray-900">
            {req.kindLabel}
            {req.leaveEndsOn && <span className="font-normal text-gray-600"> · até {fmtDate(req.leaveEndsOn)}</span>}
            {req.kind === 'afastamento' && req.keepRoom !== null && (
              <span className="font-normal text-gray-600"> · {req.keepRoom ? 'mantém o quarto' : 'libera o quarto'}</span>
            )}
          </dd>
        </>
      )}
      {req.formSubmittedAt ? (
        <>
          <dt className="text-gray-400">Motivo</dt>
          <dd className="text-gray-900">{req.reasonLabel}</dd>
          {req.reasonText && (<><dt className="text-gray-400">Detalhes</dt><dd className="text-gray-900 whitespace-pre-line">{req.reasonText}</dd></>)}
          <dt className="text-gray-400">Conversou com a liderança</dt>
          <dd className="text-gray-900">{req.talkedToLeader ? 'Sim' : 'Não'}</dd>
          <dt className="text-gray-400">De acordo com a liderança</dt>
          <dd className="text-gray-900">{req.agreesWithLeadership ? AGREES_LABEL[req.agreesWithLeadership] : '—'}</dd>
          {req.desiredLastDay && (<><dt className="text-gray-400">Saída prevista</dt><dd className="text-gray-900">{fmtDate(req.desiredLastDay)}</dd></>)}
          <dt className="text-gray-400">Formulário</dt>
          <dd className="text-gray-900">
            Enviado por {req.formSubmittedByName ?? `${req.personName} pelo link`} em {fmtDateTime(req.formSubmittedAt)}
            {req.declarationAccepted && <span className="text-gray-500"> · declaração aceita</span>}
          </dd>
        </>
      ) : (
        <>
          <dt className="text-gray-400">Formulário</dt>
          <dd className="text-amber-700">Ainda não enviado pelo obreiro</dd>
        </>
      )}
      {req.origin === 'dh' && (
        <>
          <dt className="text-gray-400">Iniciado pelo DH</dt>
          <dd className="text-gray-900">{req.requestedByName ?? 'DH'} em {fmtDateTime(req.createdAt)}</dd>
        </>
      )}
      {showLeader && req.leaderReviewedAt && (
        <>
          <dt className="text-gray-400">{req.origin === 'lider' ? 'Iniciado pelo líder' : 'OK do líder'}</dt>
          <dd className="text-gray-900">
            {req.leaderReviewedByName ?? 'líder'} em {fmtDateTime(req.leaderReviewedAt)}
            {req.leaderNotes && <span className="block text-gray-600 whitespace-pre-line">&ldquo;{req.leaderNotes}&rdquo;</span>}
          </dd>
        </>
      )}
    </dl>
  )
}
