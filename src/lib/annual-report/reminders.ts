import { createAdminClient } from '@/lib/supabase/admin'
import { addDaysIso, todayIso } from '@/lib/staff/leavePolicy'
import { getReportableUnits, getUnitReports, type AnnualReport } from './data'
import { notifyUnitLeaders } from './notify'

/**
 * Cobrança automática do balanço de fim de ano (roda no cron diário
 * /api/cron/staff-leaves): 7 dias antes do prazo e no dia do prazo, e-mail +
 * push aos líderes das unidades que ainda não confirmaram. Depois do prazo a
 * base cobra pelo botão "Cobrar pendentes" em /balanco.
 */
export async function processAnnualReportReminders(): Promise<{ reports: number; units: number }> {
  const db = createAdminClient()
  const today = todayIso()
  const { data } = await db.from('annual_reports')
    .select('id, organization_id, year, period_start, period_end, deadline, status, extra_questions, opened_at, closed_at, organizations(slug)')
    .eq('status', 'aberto')
    .in('deadline', [today, addDaysIso(today, 7)])
  const reports = (data ?? []) as unknown as Array<AnnualReport & { organizations: { slug: string } | null }>

  let units = 0
  for (const report of reports) {
    if (!report.organizations?.slug) continue
    const pending = (await getUnitReports(report.id))
      .filter(u => u.status !== 'confirmado' && (!u.last_reminder_at || u.last_reminder_at.slice(0, 10) < today))
    if (!pending.length) continue
    const all = await getReportableUnits(report.organization_id)
    const targets = all.filter(u => pending.some(p => (u.type === 'school' ? p.school_id : p.ministry_id) === u.id))
    await notifyUnitLeaders({ slug: report.organizations.slug, report, units: targets, reminder: true })
    await db.from('annual_report_units').update({ last_reminder_at: new Date().toISOString() }).in('id', pending.map(p => p.id))
    units += targets.length
  }
  return { reports: reports.length, units }
}
