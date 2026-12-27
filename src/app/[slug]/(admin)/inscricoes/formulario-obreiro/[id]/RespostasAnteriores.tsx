import type { PreviousAnswer } from '@/lib/staff/referenceForms'
import { REF_FIELD_ORDER, formatRefFieldLabel, formatRefFieldValue, hasMinorsConductAlert, orderedRefEntries } from '@/lib/staff/referenceDisplay'

// Recomendações respondidas antes de o DH trocar quem responde. Não contam
// mais para a etapa, mas continuam à vista, com alerta e consideração.
export function RespostasAnteriores({ tipo, answers }: { tipo: 'pastor' | 'amigo'; answers: unknown }) {
  const list = Array.isArray(answers) ? (answers as PreviousAnswer[]) : []
  return list.map(answer => {
    const alert = hasMinorsConductAlert(answer.form_data)
    return (
      <details key={answer.substituida_em} className="mt-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
        <summary className="cursor-pointer text-xs font-semibold text-gray-700">
          Resposta anterior{answer.nome ? ` de ${answer.nome}` : ''} · substituída em{' '}
          {new Date(answer.substituida_em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
          {alert && <span className="ml-1 text-red-700">⚠ sinalizou preocupação sobre conduta com menores</span>}
        </summary>
        <dl className="mt-2 space-y-1.5">
          {orderedRefEntries(answer.form_data ?? {}, REF_FIELD_ORDER[tipo]).map(([key, value]) => (
            <div key={key} className="text-sm">
              <dt className="text-xs text-gray-500">{formatRefFieldLabel(key)}</dt>
              <dd className="break-words text-gray-900">{formatRefFieldValue(String(value ?? ''))}</dd>
            </div>
          ))}
        </dl>
        {answer.review_notes && <p className="mt-2 text-xs text-gray-700">Consideração do DH: {answer.review_notes}</p>}
      </details>
    )
  })
}
