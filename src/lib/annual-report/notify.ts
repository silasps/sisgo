import { createAdminClient } from '@/lib/supabase/admin'
import { getRecipientUserIds } from '@/lib/notifications/recipients'
import { sendNoticeEmail, emailsOfUsers } from '@/lib/email/sendNoticeEmail'
import { fmtDate, fmtDayMonth, type AnnualReport, type UnitRef } from './data'

/**
 * Aviso aos líderes de cada unidade: abertura do fechamento ou cobrança de
 * quem ainda não confirmou. Push (fila notification_events → cron
 * /api/push/process) + e-mail, que é o que chega enquanto ninguém tem o app.
 * Só o líder da unidade recebe (UNIT_LEADER_ONLY_EVENTS) — a gestão
 * acompanha em /balanco. Devolve quantas unidades tinham líder para avisar.
 */
export async function notifyUnitLeaders(p: {
  slug: string
  report: AnnualReport
  units: UnitRef[]
  reminder: boolean
}): Promise<{ notified: number; withoutLeader: string[] }> {
  const db = createAdminClient()
  let notified = 0
  const withoutLeader: string[] = []

  for (const unit of p.units) {
    const schoolId = unit.type === 'school' ? unit.id : null
    const ministryId = unit.type === 'ministry' ? unit.id : null
    const leaderIds = await getRecipientUserIds('annual_report', p.report.organization_id, schoolId, ministryId)
    if (!leaderIds.length) { withoutLeader.push(unit.name); continue }

    await db.from('notification_events').insert({
      event_type: 'annual_report',
      payload: {
        organization_id: p.report.organization_id,
        record_id: p.report.id,
        school_id: schoolId ?? undefined,
        ministry_id: ministryId ?? undefined,
        unit_name: unit.name,
        year: p.report.year,
        deadline: fmtDayMonth(p.report.deadline),
        reminder: p.reminder,
      },
    })

    const to = await emailsOfUsers(leaderIds)
    const path = unit.type === 'school' ? `escolas/${unit.id}/balanco` : `ministerios/${unit.id}/balanco`
    await sendNoticeEmail({
      organizationId: p.report.organization_id,
      to,
      subject: p.reminder
        ? `Balanço ${p.report.year} de ${unit.name} — prazo ${fmtDayMonth(p.report.deadline)}`
        : `Balanço ${p.report.year}: preencha o de ${unit.name}`,
      title: p.reminder ? `Balanço ${p.report.year} pendente` : `Balanço ${p.report.year}`,
      paragraphs: p.reminder
        ? [
          `O balanço de ${unit.name} ainda não foi confirmado. O prazo é ${fmtDate(p.report.deadline)}.`,
          'Confira os registros do ano (práticos, impactos, eventos e turmas), complete o que falta e clique em "Confirmar balanço".',
        ]
        : [
          `A base abriu o balanço de ${p.report.year} (${fmtDate(p.report.period_start)} a ${fmtDate(p.report.period_end)}). Cada líder preenche o da sua unidade até ${fmtDate(p.report.deadline)}.`,
          `No balanço de ${unit.name} já aparece o que o sistema sabe. Confira os registros do ano (práticos, impactos, eventos e turmas), complete o que falta e confirme.`,
        ],
      cta: { url: `https://www.sisgomission.com/${p.slug}/${path}`, label: 'Abrir o balanço' },
    })
    notified++
  }
  return { notified, withoutLeader }
}
