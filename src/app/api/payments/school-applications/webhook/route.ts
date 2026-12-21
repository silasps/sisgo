import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { confirmEventPayment, getSchoolPaymentSettings, type SchoolPaymentRow } from '@/lib/school/eventPayments'
import { submitEventApplication } from '@/lib/school/eventSubmit'

type WebhookPayload = {
  event?: string
  payment?: { id?: string; status?: string; externalReference?: string }
}

const PAID_EVENTS = new Set(['payment_received', 'payment_confirmed', 'received', 'confirmed', 'received_in_cash'])

// Webhook do Asaas para inscrições de evento (Pix automático). Confere o
// token da base, marca a cobrança como paga e conclui o envio da inscrição
// (e da família) mesmo que a pessoa tenha fechado a tela do Pix.
// Liberado sem sessão no middleware (lib/supabase/middleware.ts).
export async function POST(request: NextRequest) {
  const token = (request.headers.get('asaas-access-token') ?? request.headers.get('x-sisgo-webhook-token'))?.trim()
  if (!token) return NextResponse.json({ error: 'Token ausente.' }, { status: 401 })

  let payload: WebhookPayload
  try {
    payload = await request.json()
  } catch {
    return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 })
  }

  const ref = payload.payment?.externalReference ?? ''
  const paymentId = ref.startsWith('school_payment:') ? ref.slice('school_payment:'.length) : null
  const chargeId = payload.payment?.id ?? null
  const status = String(payload.event ?? payload.payment?.status ?? '').toLowerCase()

  const db = createAdminClient()
  let row: SchoolPaymentRow | null = null
  if (paymentId && /^[0-9a-f-]{36}$/i.test(paymentId)) {
    const { data } = await db.from('school_application_payments').select('*').eq('id', paymentId).maybeSingle()
    row = data as SchoolPaymentRow | null
  }
  if (!row && chargeId) {
    const { data } = await db.from('school_application_payments').select('*').eq('provider_charge_id', chargeId).maybeSingle()
    row = data as SchoolPaymentRow | null
  }
  if (!row) return NextResponse.json({ ok: true, ignored: true, reason: 'Cobrança não encontrada.' })

  const settings = await getSchoolPaymentSettings(db, row.organization_id)
  if (!settings?.webhook_token || settings.webhook_token !== token) {
    return NextResponse.json({ error: 'Webhook não autorizado.' }, { status: 403 })
  }
  if (!PAID_EVENTS.has(status)) return NextResponse.json({ ok: true, ignored: true })

  await confirmEventPayment(db, row, { skipProviderCheck: true })
  const { data: app } = await db.from('school_applications')
    .select('id, organization_id, school_id, status, form_data, class_id, organizations(slug)')
    .eq('id', row.application_id).maybeSingle()
  if (!app) return NextResponse.json({ ok: true, ignored: true, reason: 'Inscrição não encontrada.' })
  if (app.status !== 'rascunho') return NextResponse.json({ ok: true, already_processed: true })

  const slug = (app.organizations as unknown as { slug: string } | null)?.slug ?? ''
  const result = await submitEventApplication(db, app, slug, { ...row, status: 'paid', paid_at: row.paid_at ?? new Date().toISOString() })
  return NextResponse.json({ ok: true, submitted: 'success' in result, error: 'error' in result ? result.error : null })
}
