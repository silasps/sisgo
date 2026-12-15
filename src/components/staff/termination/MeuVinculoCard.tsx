import type { StaffLeave } from '@/lib/staff/leave'
import { fmtIsoDate } from '@/lib/staff/leavePolicy'

// "Situação do vínculo" em Minha conta, durante afastamento ou desligamento
// temporário — até quando vai, o que vale nesse período e como voltar.
export function MeuVinculoCard({ leave }: { leave: StaffLeave }) {
  const isTemp = leave.kind === 'desligamento_temporario'
  const expired = leave.status === 'vencido'
  return (
    <section className={`rounded-xl border p-5 ${isTemp ? 'border-orange-200 bg-orange-50' : 'border-amber-200 bg-amber-50'}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900">Situação do vínculo: {leave.kindLabel.toLowerCase()}</h2>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-gray-700">
          {expired ? 'Prazo vencido' : `até ${fmtIsoDate(leave.endsOn)}`}
        </span>
      </div>
      <p className="mt-2 text-sm text-gray-700">
        {isTemp
          ? 'Neste período você não paga a taxa de ligação, fica sem os termos de obreiro ligado e o seu acesso ao sistema é só para consulta.'
          : 'Você continua ligado à base: a taxa de ligação continua e você mantém o acesso, os termos, a equipe e a liderança.'}
      </p>
      <p className="mt-2 text-sm text-gray-700">
        {isTemp
          ? `Para voltar, converse com a sua liderança antes de ${fmtIsoDate(leave.endsOn)}. Depois dessa data o desligamento vira definitivo e a volta passa de novo pelo processo de ligação.`
          : expired
          ? 'O prazo do afastamento terminou. Converse com a sua liderança — o DH vai registrar o seu retorno ou combinar os próximos passos.'
          : `Combine a sua volta com a liderança até ${fmtIsoDate(leave.endsOn)}.`}
      </p>
    </section>
  )
}
