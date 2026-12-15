'use client'

import { useActionState } from 'react'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { saveUnitReport, type ReportActionState } from '@/lib/annual-report/actions'
import type { AnnualReportUnit, ExtraQuestion } from '@/lib/annual-report/data'

const input = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-400'
const label = 'block text-xs font-medium text-gray-500 mb-1'

/** Parte do balanço que o líder escreve (o resto vem dos registros do ano). */
export function UnitReportForm({ slug, scope, unitId, reportId, row, questions, canEdit }: {
  slug: string
  scope: 'school' | 'ministry'
  unitId: string
  reportId: string
  row: AnnualReportUnit | null
  questions: ExtraQuestion[]
  canEdit: boolean
}) {
  const [state, send] = useActionState<ReportActionState, FormData>(saveUnitReport.bind(null, slug, scope, unitId), null)
  const confirmed = row?.status === 'confirmado'
  return (
    <form action={send} className="space-y-3">
      <input type="hidden" name="report_id" value={reportId} />
      <fieldset disabled={!canEdit} className="space-y-3">
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className={label}>Pessoas atendidas durante o ano</label>
            <input name="people_served" inputMode="numeric" defaultValue={row?.people_served ?? ''} placeholder="Ex.: 238 alunos do projeto" className={input} />
          </div>
          <div className="sm:col-span-2">
            <label className={label}>Atividades oferecidas</label>
            <input name="activities_offered" defaultValue={row?.activities_offered ?? ''} placeholder="Ex.: ballet, futebol, muay thai, artesanato" className={input} />
          </div>
        </div>
        <div>
          <label className={label}>Novidades do ano (o que começou, o que foi pioneiro)</label>
          <textarea name="highlights" rows={3} defaultValue={row?.highlights ?? ''} className={`${input} resize-none`}
            placeholder="Ex.: primeira turma da escola X, nova base pioneira em Y" />
        </div>
        {questions.length > 0 && (
          <div className="space-y-3 pt-1">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Perguntas da base</p>
            {questions.map(q => (
              <div key={q.id}>
                <label className={label}>{q.label}</label>
                {q.type === 'numero'
                  ? <input name={`q_${q.id}`} inputMode="numeric" defaultValue={(row?.answers?.[q.id] as number | null) ?? ''} className={`${input} sm:w-48`} />
                  : <textarea name={`q_${q.id}`} rows={2} defaultValue={(row?.answers?.[q.id] as string | null) ?? ''} className={`${input} resize-none`} />}
              </div>
            ))}
          </div>
        )}
      </fieldset>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state?.message && <p className="text-sm text-emerald-700">{state.message}</p>}
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <SubmitButton name="intent" value="salvar" className="px-4 py-2 text-sm font-medium rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-50">
            Salvar
          </SubmitButton>
          <SubmitButton name="intent" value="confirmar" pendingText="Confirmando…" className="px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg">
            {confirmed ? 'Confirmar de novo' : 'Confirmar balanço'}
          </SubmitButton>
        </div>
      )}
    </form>
  )
}
