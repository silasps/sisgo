import { NextResponse } from 'next/server'
import { processStaffLeaves } from '@/lib/staff/leaveCron'

// Cron diário (vercel.json): lembrete 15 dias antes e vencimento do
// afastamento / desligamento temporário — ver lib/staff/leaveCron.ts.
export async function GET(request: Request) {
  const expected = `Bearer ${process.env.CRON_SECRET}`
  if (!process.env.CRON_SECRET || request.headers.get('authorization') !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return NextResponse.json(await processStaffLeaves())
}
