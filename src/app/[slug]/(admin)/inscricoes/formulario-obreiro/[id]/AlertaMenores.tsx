import { hasMinorsConductAlert } from '@/lib/staff/referenceDisplay'

// Alerta de conduta com menores: diz de quem é a resposta e o que a pessoa
// escreveu, para não parecer que contradiz a outra recomendação da mesma tela.
// Depois do OK do DH fica só o registro, sem o vermelho.
export function AlertaMenores({ data, quem, reviewed = false }: { data: unknown; quem: string; reviewed?: boolean }) {
  if (!hasMinorsConductAlert(data)) return null
  const d = data as Record<string, string>
  const nome = (d.ref_nome ?? d.pastor_nome ?? '').trim()
  const detalhe = d.conduta_menores_detalhe?.trim()
  return (
    <div className={`rounded-lg border px-3 py-2 text-xs ${reviewed ? 'border-gray-200 bg-gray-50 text-gray-700' : 'border-red-200 bg-red-50 text-red-800'}`}>
      <p className="font-semibold">
        {reviewed ? 'Alerta já analisado pelo DH: ' : '⚠ '}
        {nome ? `${nome} (${quem})` : `Quem respondeu como ${quem}`} marcou “Sim” na pergunta sobre conduta inadequada com menores
      </p>
      {detalhe && <p className="mt-1 whitespace-pre-wrap">O que escreveu: “{detalhe}”</p>}
      {!reviewed && (
        <p className="mt-1">Se o texto não combina com o “Sim”, pode ter sido engano ao marcar. Confirme com a pessoa e registre abaixo; depois do OK, o alerta sai do vermelho.</p>
      )}
    </div>
  )
}
