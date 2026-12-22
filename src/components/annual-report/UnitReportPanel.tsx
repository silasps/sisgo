import Link from '@/components/ui/PrefetchLink'
import { CheckCircle2, Clock, Lock } from 'lucide-react'
import {
  currentYear, ensureUnitReport, fmtDate, getActivities, getClassCounts, getOpenReport, getReportByYear,
  getSchoolForLinkedMinistry, questionsForUnit, resolvePeriod, type UnitRef,
} from '@/lib/annual-report/data'
import { ActivityList } from './ActivityList'
import { ClassCountForm, LegacyClassForm } from './ClassForms'
import { UnitReportForm } from './UnitReportForm'

const card = 'bg-white rounded-xl border border-gray-200 p-4 md:p-5'

/**
 * Aba "Balanço" da escola/ministério: registros do período (práticos,
 * impactos, eventos), turmas com nº de alunos e — com o fechamento aberto —
 * a parte que o líder escreve e confirma.
 */
export async function UnitReportPanel({ slug, orgId, unit, canEdit, searchParams }: {
  slug: string
  orgId: string
  unit: UnitRef
  canEdit: boolean
  searchParams: { de?: string; ate?: string }
}) {
  // Ministério vinculado a uma escola: é o mesmo time; o balanço é na escola.
  if (unit.type === 'ministry') {
    const school = await getSchoolForLinkedMinistry(orgId, unit.id)
    if (school) {
      return (
        <div className={card}>
          <p className="text-sm text-gray-700">
            O balanço de {unit.name} é feito junto com a escola vinculada:{' '}
            <Link href={`/${slug}/escolas/${school.id}/balanco`} className="text-brand-600 font-medium underline underline-offset-2">{school.name}</Link>.
          </p>
        </div>
      )
    }
  }

  const openReport = await getOpenReport(orgId)
  const year = openReport?.year ?? currentYear()
  const report = openReport ?? await getReportByYear(orgId, year)
  const period = resolvePeriod(searchParams, report, year)
  const ref = { type: unit.type, id: unit.id }
  const [activities, classes, row] = await Promise.all([
    getActivities(orgId, period, ref),
    unit.type === 'school' ? getClassCounts(orgId, period, unit.id) : Promise.resolve([]),
    report ? ensureUnitReport(report, ref) : Promise.resolve(null),
  ])
  const totalStudents = classes.reduce((n, c) => n + c.total, 0)
  const reached = activities.reduce((n, a) => n + (a.people_reached ?? 0), 0)

  return (
    <div className="space-y-4">
      {/* Período */}
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <div>
          <label className="block text-xs text-gray-500 mb-1">De</label>
          <input type="date" name="de" defaultValue={period.start} className="px-2 py-1.5 border border-gray-200 rounded-lg" />
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">Até</label>
          <input type="date" name="ate" defaultValue={period.end} className="px-2 py-1.5 border border-gray-200 rounded-lg" />
        </div>
        <button className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50">Filtrar</button>
        <p className="text-xs text-gray-400 w-full">
          {unit.type === 'school' ? `${totalStudents.toLocaleString('pt-BR')} aluno(s) em ${classes.length} turma(s) · ` : ''}
          {activities.length} registro(s) · {reached.toLocaleString('pt-BR')} pessoa(s) alcançada(s) no período
        </p>
      </form>

      {/* Fechamento */}
      {report && (
        <div className={`${card} ${report.status === 'aberto' && row?.status !== 'confirmado' ? 'border-amber-300' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-semibold text-gray-900">Balanço {report.year}</h2>
            {report.status === 'encerrado' ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600"><Lock size={12} /> Encerrado pela base</span>
            ) : row?.status === 'confirmado' ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700"><CheckCircle2 size={12} /> Confirmado em {fmtDate(row.confirmed_at)}</span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700"><Clock size={12} /> Prazo {fmtDate(report.deadline)}</span>
            )}
          </div>
          {report.status === 'aberto' && (
            <p className="text-sm text-gray-600 mb-3">
              Confira os registros e as turmas abaixo (é deles que saem os números do balanço), complete o que falta aqui e confirme.
              Depois de confirmar, ainda dá para corrigir até a base encerrar.
            </p>
          )}
          <UnitReportForm
            slug={slug} scope={unit.type} unitId={unit.id} reportId={report.id} row={row}
            questions={questionsForUnit(report, unit.type)}
            canEdit={canEdit && report.status === 'aberto'}
          />
        </div>
      )}

      {/* Registros do ano */}
      <div className={card}>
        <h2 className="font-semibold text-gray-900">Práticos, impactos e eventos</h2>
        <p className="text-sm text-gray-500 mt-0.5 mb-3">
          Registre durante o ano, quando acontece: local, datas e quantas pessoas foram alcançadas. O balanço soma tudo sozinho.
        </p>
        <ActivityList slug={slug} scope={unit.type} unitId={unit.id} activities={activities} canEdit={canEdit} />
      </div>

      {/* Turmas */}
      {unit.type === 'school' && (
        <div className={card}>
          <h2 className="font-semibold text-gray-900">Turmas do período</h2>
          <p className="text-sm text-gray-500 mt-0.5 mb-3">
            Conta o nº de alunos cadastrados na turma. Se nem todos estão no sistema, informe o número real — ele passa a valer no balanço.
          </p>
          {classes.length === 0 ? (
            <p className="text-sm text-gray-400 mb-3">Nenhuma turma no período.</p>
          ) : (
            <div className="overflow-x-auto mb-3">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500 border-b border-gray-100">
                    <th className="py-2 pr-3 font-medium">Turma</th>
                    <th className="py-2 pr-3 font-medium">Período</th>
                    <th className="py-2 pr-3 font-medium text-right">Cadastrados</th>
                    <th className="py-2 font-medium">Nº informado</th>
                  </tr>
                </thead>
                <tbody>
                  {classes.map(c => (
                    <tr key={c.id} className="border-b border-gray-50">
                      <td className="py-2 pr-3 text-gray-900">{c.name}</td>
                      <td className="py-2 pr-3 text-gray-500 whitespace-nowrap">{fmtDate(c.startsAt)} a {fmtDate(c.endsAt)}</td>
                      <td className="py-2 pr-3 text-right text-gray-700">{c.enrolled}</td>
                      <td className="py-2">
                        {canEdit
                          ? <ClassCountForm slug={slug} schoolId={unit.id} classId={c.id} reported={c.reported} />
                          : <span className="text-gray-700">{c.reported ?? '—'}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {canEdit && <LegacyClassForm slug={slug} schoolId={unit.id} />}
        </div>
      )}
    </div>
  )
}
