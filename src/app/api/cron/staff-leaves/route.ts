import { NextResponse } from 'next/server'
import { processStaffLeaves } from '@/lib/staff/leaveCron'
import { processAnnualReportReminders } from '@/lib/annual-report/reminders'

// Cron diário (vercel.json): lembrete 15 dias antes e vencimento do
// afastamento / desligamento temporário — ver lib/staff/leaveCron.ts — e a
// cobrança do balanço de fim de ano (lib/annual-report/reminders.ts).
export async function GET(request: Request) {
  const expected = `Bearer ${process.env.CRON_SECRET}`
  if (!process.env.CRON_SECRET || request.headers.get('authorization') !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const leaves = await processStaffLeaves()
  const annualReports = await processAnnualReportReminders().catch(e => ({ error: e instanceof Error ? e.message : 'erro' }))
  return NextResponse.json({ ...leaves, annualReports })
}
