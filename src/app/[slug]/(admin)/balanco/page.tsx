import Link from '@/components/ui/PrefetchLink'
import { redirect } from 'next/navigation'
import { ArrowDown, ArrowUp, CheckCircle2, Clock, Eye, EyeOff, Lock, Printer } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { Header } from '@/components/layout/Header'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'
import { addDaysIso, todayIso } from '@/lib/staff/leavePolicy'
import {
  FIXED_SECTIONS, currentYear, fmtDate, getActivities, getOpenReport, getReportByYear, getReportYears,
  getReportableUnits, getSections, getUnitReports, getUnitsWithLeader, resolvePeriod, type ReportItem, type ReportSection,
} from '@/lib/annual-report/data'
import { consolidate, type UnitFilter } from '@/lib/annual-report/consolidate'
import { changeReportSection, deleteReportItem, setAnnualReportStatus } from '@/lib/annual-report/actions'
import { ActivityList } from '@/components/annual-report/ActivityList'
import { SectionBody, sectionHasContent } from '@/components/annual-report/SectionBody'
import { AddItemForm, AddSectionForm, OpenReportForm, RemindForm, RenameSectionForm, ReportSettingsForm } from '@/components/annual-report/ReportForms'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ ano?: string; de?: string; ate?: string; unidade?: string }>
}

const card = 'bg-white rounded-xl border border-gray-200 p-4 md:p-5'
const smallBtn = 'inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-50'

/**
 * Balanço de fim de ano (lib/annual-report): a gestão abre o fechamento,
 * acompanha quem confirmou, cobra os pendentes e monta a página com os
 * totais (filtráveis por período e unidade), mais seções e dados à mão.
 */
export default async function BalancoPage({ params, searchParams }: Props) {
  const { slug } = await params
  const sp = await searchParams
  const supabase = await createClient()
  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('organizations').select('id, name').eq('slug', slug).single(),
  ])
  if (!user || !org) redirect('/login')
  const { role } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!isManagementRole(role)) redirect(`/${slug}/dashboard`)

  const today = todayIso()
  const openReport = await getOpenReport(org.id)
  const year = Number(sp.ano) || openReport?.year || currentYear()
  const [report, reportYears, units] = await Promise.all([
    getReportByYear(org.id, year),
    getReportYears(org.id),
    getReportableUnits(org.id),
  ])
  const years = [...new Set([currentYear(), ...reportYears])].sort((a, b) => b - a)
  const period = resolvePeriod(sp, report, year)
  const unitFilter: UnitFilter = sp.unidade?.startsWith('s:') ? { type: 'school', id: sp.unidade.slice(2) }
    : sp.unidade?.startsWith('m:') ? { type: 'ministry', id: sp.unidade.slice(2) } : null

  const [data, sectionsData, unitRows, allActivities, withLeader] = await Promise.all([
    consolidate(org.id, period, report, unitFilter),
    report ? getSections(report.id) : Promise.resolve({ sections: [] as ReportSection[], items: [] as ReportItem[] }),
    report ? getUnitReports(report.id) : Promise.resolve([]),
    unitFilter ? Promise.resolve([]) : getActivities(org.id, period),
    report ? getUnitsWithLeader(org.id) : Promise.resolve(new Set<string>()),
  ])
  const baseActivities = allActivities.filter(a => !a.school_id && !a.ministry_id)

  // Sem fechamento aberto no ano: mostra as seções fixas (só o calculado).
  const sections: ReportSection[] = report
    ? sectionsData.sections
    : FIXED_SECTIONS.map((f, i) => ({ id: f.key, report_id: '', key: f.key, title: f.title, kind: f.kind, position: i, hidden: false }))
  const itemsOf = (id: string) => sectionsData.items.filter(i => i.section_id === id)

  const statusOf = (u: { type: string; id: string }) =>
    unitRows.find(r => (u.type === 'school' ? r.school_id : r.ministry_id) === u.id)
  const pendingUnits = units.filter(u => statusOf(u)?.status !== 'confirmado')
  const late = report?.status === 'aberto' && today > report.deadline
  const qs = new URLSearchParams({ ano: String(year), de: period.start, ate: period.end, ...(sp.unidade ? { unidade: sp.unidade } : {}) })
  const sectionAction = changeReportSection.bind(null, slug)
  const removeItem = deleteReportItem.bind(null, slug)
  const statusAction = setAnnualReportStatus.bind(null, slug)

  return (
    <>
      <Header title="Balanço do ano" />
      <main className="p-4 md:p-6 space-y-4 max-w-6xl w-full mx-auto overflow-y-auto">
        {/* Filtros */}
        <form method="get" className={`${card} flex flex-wrap items-end gap-3 text-sm`}>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Ano</label>
            <select name="ano" defaultValue={year} className="px-2 py-1.5 border border-gray-200 rounded-lg bg-white">
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">De</label>
            <input type="date" name="de" defaultValue={period.start} className="px-2 py-1.5 border border-gray-200 rounded-lg" />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Até</label>
            <input type="date" name="ate" defaultValue={period.end} className="px-2 py-1.5 border border-gray-200 rounded-lg" />
          </div>
          <div className="min-w-[12rem]">
            <label className="block text-xs text-gray-500 mb-1">Unidade</label>
            <select name="unidade" defaultValue={sp.unidade ?? ''} className="w-full px-2 py-1.5 border border-gray-200 rounded-lg bg-white">
              <option value="">Toda a base</option>
              <optgroup label="Escolas">
                {units.filter(u => u.type === 'school').map(u => <option key={u.id} value={`s:${u.id}`}>{u.name}</option>)}
              </optgroup>
              <optgroup label="Ministérios">
                {units.filter(u => u.type === 'ministry').map(u => <option key={u.id} value={`m:${u.id}`}>{u.name}</option>)}
              </optgroup>
            </select>
          </div>
          <button className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50">Filtrar</button>
          <Link href={`/${slug}/imprimir-balanco?${qs}`} target="_blank"
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-medium">
            <Printer size={14} /> Imprimir / PDF
          </Link>
        </form>

        {/* Fechamento */}
        {!report ? (
          <div className={card}>
            <h2 className="font-semibold text-gray-900">O balanço de {year} ainda não foi aberto</h2>
            <p className="text-sm text-gray-600 mt-1 mb-4">
              Ao abrir, cada líder de escola e de ministério recebe um aviso (e-mail e app) para conferir os registros do ano e
              confirmar o balanço da sua unidade até o prazo. Os números abaixo já são o que o sistema sabe até agora.
            </p>
            <OpenReportForm slug={slug} year={year} defaultDeadline={addDaysIso(today, 14)} />
          </div>
        ) : (
          <div className={`${card} ${late ? 'border-red-200' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-gray-900">Balanço {report.year}</h2>
                <p className="text-sm text-gray-500">
                  {fmtDate(report.period_start)} a {fmtDate(report.period_end)} · prazo {fmtDate(report.deadline)}
                  {late && <span className="text-red-600 font-medium"> (vencido)</span>}
                </p>
              </div>
              {report.status === 'encerrado'
                ? <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600"><Lock size={12} /> Encerrado</span>
                : <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700"><Clock size={12} /> Aberto para os líderes</span>}
            </div>
            <div className="mt-3">
              <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                <span>{units.length - pendingUnits.length} de {units.length} unidades confirmaram</span>
              </div>
              <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                <div className="h-full bg-emerald-500" style={{ width: `${units.length ? Math.round(((units.length - pendingUnits.length) / units.length) * 100) : 0}%` }} />
              </div>
            </div>
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-brand-600 font-medium">Ver unidades</summary>
              <ul className="mt-2 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
                {units.map(u => {
                  const r = statusOf(u)
                  return (
                    <li key={`${u.type}:${u.id}`} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        <Link href={`/${slug}/${u.type === 'school' ? 'escolas' : 'ministerios'}/${u.id}/balanco`} className="text-gray-800 hover:underline">{u.name}</Link>
                        {!withLeader.has(`${u.type}:${u.id}`) && <span className="ml-1.5 text-[11px] text-red-600" title="Ninguém recebe o aviso: a gestão preenche ou atribui um líder">sem líder</span>}
                      </span>
                      {r?.status === 'confirmado'
                        ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><CheckCircle2 size={12} /> {fmtDate(r.confirmed_at)}</span>
                        : <span className={`text-xs ${r?.status === 'rascunho' ? 'text-amber-700' : 'text-gray-400'}`}>{r?.status === 'rascunho' ? 'Em preenchimento' : 'Pendente'}</span>}
                    </li>
                  )
                })}
              </ul>
            </details>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {report.status === 'aberto' && <RemindForm slug={slug} reportId={report.id} pendingCount={pendingUnits.length} />}
              <form action={statusAction}>
                <input type="hidden" name="report_id" value={report.id} />
                <input type="hidden" name="status" value={report.status === 'aberto' ? 'encerrado' : 'aberto'} />
                {report.status === 'aberto' ? (
                  <ConfirmSubmitButton confirmMessage={`Encerrar o balanço de ${report.year}? Os líderes não conseguem mais editar (dá para reabrir depois).`}
                    className="px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-200 bg-white hover:bg-gray-50">
                    Encerrar
                  </ConfirmSubmitButton>
                ) : (
                  <SubmitButton className="px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-50">Reabrir</SubmitButton>
                )}
              </form>
            </div>
            {report.status === 'aberto' && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-gray-600 font-medium">Prazo, período e perguntas extras</summary>
                <ReportSettingsForm slug={slug} reportId={report.id} periodStart={report.period_start} periodEnd={report.period_end}
                  deadline={report.deadline} questions={report.extra_questions ?? []} />
              </details>
            )}
          </div>
        )}

        {/* Registros da base como um todo */}
        {!unitFilter && (
          <details className={card}>
            <summary className="cursor-pointer font-semibold text-gray-900">
              Registros da base <span className="text-sm font-normal text-gray-500">({baseActivities.length}) — impactos e eventos da base toda, sem uma unidade só</span>
            </summary>
            <div className="mt-3">
              <ActivityList slug={slug} scope="base" unitId={null} activities={baseActivities} canEdit />
            </div>
          </details>
        )}

        {/* Seções */}
        {sections.map((s, idx) => {
          const items = itemsOf(s.id)
          return (
            <section key={s.id} className={`${card} ${s.hidden ? 'opacity-60' : ''}`}>
              <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                <div>
                  <h2 className="font-bold text-gray-900 text-lg">{s.title}</h2>
                  {s.hidden && <p className="text-xs text-gray-500">Oculta — não sai na impressão</p>}
                </div>
                {report && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <RenameSectionForm slug={slug} sectionId={s.id} title={s.title} />
                    {(['up', 'down', 'toggle'] as const).map(op => (
                      (op === 'up' && idx === 0) || (op === 'down' && idx === sections.length - 1) ? null : (
                        <form key={op} action={sectionAction}>
                          <input type="hidden" name="section_id" value={s.id} />
                          <input type="hidden" name="op" value={op} />
                          <SubmitButton className={smallBtn} pendingText="…"
                            title={op === 'up' ? 'Subir' : op === 'down' ? 'Descer' : s.hidden ? 'Mostrar' : 'Ocultar'}>
                            {op === 'up' ? <ArrowUp size={12} /> : op === 'down' ? <ArrowDown size={12} /> : s.hidden ? <Eye size={12} /> : <EyeOff size={12} />}
                          </SubmitButton>
                        </form>
                      )
                    ))}
                    {!s.key && (
                      <form action={sectionAction}>
                        <input type="hidden" name="section_id" value={s.id} />
                        <input type="hidden" name="op" value="delete" />
                        <ConfirmSubmitButton confirmMessage={`Excluir a seção "${s.title}" e os dados dela?`} className={`${smallBtn} text-red-600`}>
                          Excluir
                        </ConfirmSubmitButton>
                      </form>
                    )}
                  </div>
                )}
              </div>

              <SectionBody sectionKey={s.key} kind={s.kind} items={[]} data={data} variant="screen" year={year} />
              {!sectionHasContent(s.key, items, data) && (
                <p className="text-sm text-gray-400">
                  {s.key && ['alunos', 'brasil', 'mundo', 'ministerios', 'perguntas'].includes(s.key)
                    ? 'Nada registrado no período ainda.'
                    : 'Nenhum dado ainda — use "+ Dado" para incluir.'}
                </p>
              )}

              {/* Dados inseridos à mão */}
              {items.length > 0 && (
                <div className="mt-3 space-y-1">
                  <SectionBody sectionKey={null} kind={s.kind} items={items} data={data} variant="screen" year={year} />
                  <ul className="flex flex-wrap gap-2 pt-1">
                    {items.map(i => (
                      <li key={i.id}>
                        <form action={removeItem} className="inline">
                          <input type="hidden" name="item_id" value={i.id} />
                          <ConfirmSubmitButton confirmMessage={`Excluir o dado "${i.label}"?`} className="text-[11px] text-red-600 hover:underline">
                            Excluir “{i.label.length > 24 ? `${i.label.slice(0, 24)}…` : i.label}”
                          </ConfirmSubmitButton>
                        </form>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {s.key === 'novidades' && data.highlights.length > 0 && (
                <div className="mt-3 rounded-lg bg-gray-50 p-3">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">O que os líderes escreveram (para inspirar os dados acima)</p>
                  <ul className="text-sm text-gray-700 space-y-1">
                    {data.highlights.map((h, i) => <li key={i}><span className="font-medium">{h.unitName}:</span> <span className="whitespace-pre-line">{h.text}</span></li>)}
                  </ul>
                </div>
              )}
              {s.key === 'alunos' && data.students.classes.length > 0 && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-gray-500">De onde vêm os números ({data.students.classes.length} turma(s))</summary>
                  <ul className="mt-1 text-xs text-gray-600 space-y-0.5">
                    {data.students.classes.map(c => (
                      <li key={c.id}>{c.schoolName} · {c.name}: {c.total}{c.reported != null ? ' (informado pelo líder)' : ''}</li>
                    ))}
                  </ul>
                </details>
              )}

              {report && <div className="mt-3"><AddItemForm slug={slug} sectionId={s.id} kind={s.kind} /></div>}
              {!report && <p className="mt-2 text-xs text-gray-400">Abra o balanço do ano para inserir dados à mão nesta seção.</p>}
            </section>
          )
        })}

        {report && <AddSectionForm slug={slug} reportId={report.id} />}
      </main>
    </>
  )
}
