import Link from '@/components/ui/PrefetchLink'
import { ClipboardList } from 'lucide-react'
import { getMySchools, getMyMinistries } from '@/lib/auth/unit-access'
import type { RolePreview } from '@/lib/role-preview'
import { fmtDate, getOpenReport, getReportableUnits, getUnitReports } from '@/lib/annual-report/data'
import { todayIso } from '@/lib/staff/leavePolicy'

/**
 * Pendentes: balanço de fim de ano das unidades que a pessoa lidera e que
 * ainda não foi confirmado (só enquanto a base está com o fechamento aberto).
 */
export async function AnnualReportPendingCard({ slug, orgId, userId, role, preview }: {
  slug: string; orgId: string; userId: string; role: string; preview: RolePreview | null
}) {
  const report = await getOpenReport(orgId)
  if (!report || !userId) return null
  const ctx = { userId, orgId, role, preview }
  const [schools, ministries] = await Promise.all([getMySchools(ctx), getMyMinistries(ctx)])
  const led = new Set([
    ...schools.filter(s => s.link === 'lider').map(s => `school:${s.id}`),
    ...ministries.filter(m => m.link === 'lider').map(m => `ministry:${m.id}`),
  ])
  if (!led.size) return null

  const [units, rows] = await Promise.all([getReportableUnits(orgId), getUnitReports(report.id)])
  const pending = units.filter(u => led.has(`${u.type}:${u.id}`)).filter(u => {
    const row = rows.find(r => (u.type === 'school' ? r.school_id : r.ministry_id) === u.id)
    return !row || row.status !== 'confirmado'
  })
  if (!pending.length) return null
  const late = todayIso() > report.deadline

  return (
    <div className={`rounded-xl border px-4 py-3 ${late ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'}`}>
      <div className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wide ${late ? 'text-red-700' : 'text-amber-700'}`}>
        <ClipboardList size={14} /> Balanço {report.year} — {late ? 'prazo vencido' : `prazo ${fmtDate(report.deadline)}`}
      </div>
      <div className="mt-2 space-y-1.5">
        {pending.map(u => (
          <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-800">
            <span>Balanço de <strong>{u.name}</strong> ainda não confirmado</span>
            <Link href={`/${slug}/${u.type === 'school' ? 'escolas' : 'ministerios'}/${u.id}/balanco`}
              className="text-xs font-semibold text-brand-700 hover:text-brand-900 underline underline-offset-2">
              Preencher →
            </Link>
          </div>
        ))}
      </div>
    </div>
  )
}
