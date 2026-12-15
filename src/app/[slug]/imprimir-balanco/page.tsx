import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import {
  FIXED_SECTIONS, currentYear, fmtDate, getOpenReport, getReportByYear, getSections, resolvePeriod,
  type ReportItem, type ReportSection,
} from '@/lib/annual-report/data'
import { consolidate, type UnitFilter } from '@/lib/annual-report/consolidate'
import { SectionBody, sectionHasContent } from '@/components/annual-report/SectionBody'
import { PrintBar } from '@/components/annual-report/PrintBar'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ ano?: string; de?: string; ate?: string; unidade?: string }>
}

export const metadata = { title: 'Balanço do ano' }

// Versão para imprimir/PDF do balanço (/balanco → "Imprimir / PDF"): fora do
// layout do app, uma seção por página (A4 deitada), com capa. Seções ocultas
// ou sem conteúdo não saem.
export default async function ImprimirBalancoPage({ params, searchParams }: Props) {
  const { slug } = await params
  const sp = await searchParams
  const supabase = await createClient()
  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('organizations').select('id, name').eq('slug', slug).single(),
  ])
  if (!user) redirect('/login')
  if (!org) notFound()
  const { role } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!isManagementRole(role)) notFound()

  const openReport = await getOpenReport(org.id)
  const year = Number(sp.ano) || openReport?.year || currentYear()
  const report = await getReportByYear(org.id, year)
  const period = resolvePeriod(sp, report, year)
  const unitFilter: UnitFilter = sp.unidade?.startsWith('s:') ? { type: 'school', id: sp.unidade.slice(2) }
    : sp.unidade?.startsWith('m:') ? { type: 'ministry', id: sp.unidade.slice(2) } : null
  const [data, sectionsData] = await Promise.all([
    consolidate(org.id, period, report, unitFilter),
    report ? getSections(report.id) : Promise.resolve({ sections: [] as ReportSection[], items: [] as ReportItem[] }),
  ])
  const sections: ReportSection[] = report
    ? sectionsData.sections
    : FIXED_SECTIONS.map((f, i) => ({ id: f.key, report_id: '', key: f.key, title: f.title, kind: f.kind, position: i, hidden: false }))
  const itemsOf = (id: string) => sectionsData.items.filter(i => i.section_id === id)
  const visible = sections.filter(s => !s.hidden && sectionHasContent(s.key, itemsOf(s.id), data))
  const fullYear = period.start === `${year}-01-01` && period.end === `${year}-12-31`
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => !!v) as Array<[string, string]>)

  return (
    <div className="min-h-screen bg-gray-200 print:bg-white">
      <style>{`
        @page { size: A4 landscape; margin: 0; }
        @media print {
          html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .slide { box-shadow: none !important; margin: 0 !important; }
        }
      `}</style>
      <PrintBar backHref={`/${slug}/balanco?${qs}`} />
      <div className="py-6 print:py-0 space-y-6 print:space-y-0">
        {/* Capa */}
        <div className="slide mx-auto w-[297mm] h-[210mm] flex flex-col justify-end p-[18mm] bg-brand-500 text-white shadow-xl break-after-page">
          <p className="text-[64px] font-black leading-none uppercase">{org.name}</p>
          <p className="mt-4 text-[44px] font-black uppercase opacity-90">Nosso {year}</p>
          {!fullYear && <p className="mt-2 text-xl opacity-80">{fmtDate(period.start)} a {fmtDate(period.end)}</p>}
        </div>
        {visible.map(s => (
          <div key={s.id} className="slide mx-auto w-[297mm] min-h-[210mm] p-[16mm] bg-[#F6F1E7] shadow-xl break-after-page break-inside-avoid">
            <h2 className="text-[44px] font-black uppercase leading-tight text-gray-900 mb-8">{s.title}</h2>
            <div className="space-y-6">
              <SectionBody sectionKey={s.key} kind={s.kind} items={[]} data={data} variant="print" year={year} />
              <SectionBody sectionKey={null} kind={s.kind} items={itemsOf(s.id)} data={data} variant="print" year={year} />
            </div>
          </div>
        ))}
        {visible.length === 0 && (
          <p className="text-center text-gray-600 print:hidden">Nada para imprimir no período escolhido.</p>
        )}
      </div>
    </div>
  )
}
