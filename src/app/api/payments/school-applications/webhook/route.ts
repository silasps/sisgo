import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { chargeIdsFromWebhook } from '@/lib/payments/gateway'
import { getPaymentProvider } from '@/lib/payments/providers'
import { confirmEventPayment, getSchoolPaymentSettings, type SchoolPaymentRow } from '@/lib/school/eventPayments'
import { submitEventApplication } from '@/lib/school/eventSubmit'

// Aviso de pagamento das plataformas (?provider=...; sem isso, Asaas) para
// inscrições de evento. O aviso só aponta a cobrança: quem diz se está paga é
// a consulta à própria plataforma. Paga → conclui o envio da inscrição (e da
// família), mesmo que a pessoa tenha fechado a tela.
// Liberado sem sessão no middleware (lib/supabase/middleware.ts).
export async function POST(request: NextRequest) {
  const query = request.nextUrl.searchParams
  const provider = getPaymentProvider(query.get('provider') ?? 'asaas')
  if (!provider) return NextResponse.json({ error: 'Plataforma desconhecida.' }, { status: 404 })

  const token = (request.headers.get('asaas-access-token') ?? request.headers.get('x-sisgo-webhook-token'))?.trim()
  if (provider.webhook.needsToken && !token) return NextResponse.json({ error: 'Token ausente.' }, { status: 401 })

  // Teste de cadastro da plataforma pode vir sem corpo: responde 200 e ignora.
  const payload: unknown = await request.json().catch(() => null)
  const chargeIds = chargeIdsFromWebhook(provider.id, payload, query)
  if (!chargeIds.length) return NextResponse.json({ ok: true, ignored: true })

  const db = createAdminClient()
  const { data } = await db.from('school_application_payments').select('*').eq('provider', provider.id).in('provider_charge_id', chargeIds)
  const rows = (data ?? []) as SchoolPaymentRow[]
  if (!rows.length) return NextResponse.json({ ok: true, ignored: true, reason: 'Cobrança não encontrada.' })

  let submitted = 0
  for (const row of rows) {
    if (provider.webhook.needsToken) {
      const settings = await getSchoolPaymentSettings(db, row.organization_id)
      if (!settings?.webhook_token || settings.webhook_token !== token) {
        return NextResponse.json({ error: 'Webhook não autorizado.' }, { status: 403 })
      }
    }
    let paid: boolean
    try {
      paid = await confirmEventPayment(db, row)
    } catch (err) {
      // Erro aqui faz a plataforma mandar o aviso de novo mais tarde.
      console.error('[webhook pagamento]', provider.id, row.id, err instanceof Error ? err.message : err)
      return NextResponse.json({ error: 'Não foi possível conferir o pagamento agora.' }, { status: 502 })
    }
    if (!paid) continue

    const { data: app } = await db.from('school_applications')
      .select('id, organization_id, school_id, status, form_data, class_id, organizations(slug)')
      .eq('id', row.application_id).maybeSingle()
    if (!app || app.status !== 'rascunho') continue
    const slug = (app.organizations as unknown as { slug: string } | null)?.slug ?? ''
    const result = await submitEventApplication(db, app, slug, { ...row, status: 'paid', paid_at: row.paid_at ?? new Date().toISOString() })
    if ('error' in result) console.error('[webhook pagamento] pago, mas não enviou', row.id, result.error)
    else submitted++
  }
  return NextResponse.json({ ok: true, submitted })
}
