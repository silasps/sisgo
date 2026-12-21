import type { createAdminClient } from '@/lib/supabase/admin'
import { createAsaasPixCharge, isAsaasPaymentPaid } from '@/lib/payments/asaas'
import type { EventFormConfig } from '@/lib/school/eventForm'

type AdminClient = ReturnType<typeof createAdminClient>

// Pix automático das inscrições de evento (migration 191). O organizador
// escolhe "automático" no formulário do evento; vale só se a base tiver o
// gateway pronto em Configurações. Senão, o formulário usa o Pix manual com
// comprovante, como antes.

export type SchoolPaymentSettings = {
  organization_id: string
  provider: 'asaas'
  environment: 'sandbox' | 'production'
  access_token: string | null
  default_customer_id: string | null
  webhook_token: string | null
  enabled: boolean
}

export type SchoolPaymentRow = {
  id: string
  application_id: string
  organization_id: string
  amount: number
  provider_charge_id: string | null
  pix_copy_paste: string | null
  pix_qr_base64: string | null
  status: 'pending' | 'paid' | 'cancelled'
  paid_at: string | null
  created_at: string
}

export async function getSchoolPaymentSettings(db: AdminClient, organizationId: string): Promise<SchoolPaymentSettings | null> {
  const { data } = await db.from('school_payment_settings').select('*').eq('organization_id', organizationId).maybeSingle()
  return (data as SchoolPaymentSettings | null) ?? null
}

export function gatewayReady(s: SchoolPaymentSettings | null): s is SchoolPaymentSettings & { access_token: string; default_customer_id: string } {
  return !!(s?.enabled && s.access_token && s.default_customer_id)
}

/** O evento cobra pelo Pix automático? (escolhido pelo organizador e gateway pronto na base). */
export async function automaticPaymentReady(db: AdminClient, organizationId: string, config: EventFormConfig | null): Promise<boolean> {
  if (config?.payment_mode !== 'automatico') return false
  return gatewayReady(await getSchoolPaymentSettings(db, organizationId))
}

function saoPauloToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

const REUSE_HOURS = 20

/** Cobrança Pix da inscrição: reaproveita a pendente de mesmo valor (recarregar a tela não gera outra). */
export async function getOrCreateEventCharge(db: AdminClient, params: {
  organizationId: string
  applicationId: string
  amount: number
  description: string
}): Promise<SchoolPaymentRow> {
  const settings = await getSchoolPaymentSettings(db, params.organizationId)
  if (!gatewayReady(settings)) throw new Error('O pagamento automático não está configurado nesta base.')
  const amount = Number(params.amount.toFixed(2))
  const since = new Date(Date.now() - REUSE_HOURS * 3600_000).toISOString()
  const { data: pending } = await db.from('school_application_payments')
    .select('*').eq('application_id', params.applicationId).eq('status', 'pending').gte('created_at', since)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  const current = pending as SchoolPaymentRow | null
  if (current && Number(current.amount) === amount && current.pix_copy_paste) return current
  if (current) await db.from('school_application_payments').update({ status: 'cancelled' }).eq('id', current.id)

  const { data: created, error } = await db.from('school_application_payments').insert({
    organization_id: params.organizationId,
    application_id: params.applicationId,
    amount,
    provider: settings.provider,
  }).select('*').single()
  if (error || !created) throw new Error('Não foi possível iniciar o pagamento.')
  const charge = await createAsaasPixCharge({
    accessToken: settings.access_token,
    environment: settings.environment,
    customerId: settings.default_customer_id,
    amount,
    dueDate: saoPauloToday(),
    description: params.description.slice(0, 480),
    externalReference: `school_payment:${created.id}`,
  })
  const { data: updated } = await db.from('school_application_payments').update({
    provider_charge_id: charge.providerChargeId,
    pix_copy_paste: charge.pixCopyPaste,
    pix_qr_base64: charge.pixQrCodeBase64,
  }).eq('id', created.id).select('*').single()
  return updated as SchoolPaymentRow
}

/**
 * Marca como paga (update condicional = trava: webhook e consulta da tela
 * podem chegar juntos). Devolve true se o pagamento está pago.
 */
export async function confirmEventPayment(db: AdminClient, payment: SchoolPaymentRow, opts: { skipProviderCheck?: boolean } = {}): Promise<boolean> {
  if (payment.status === 'paid') return true
  if (payment.status !== 'pending' || !payment.provider_charge_id) return false
  if (!opts.skipProviderCheck) {
    const settings = await getSchoolPaymentSettings(db, payment.organization_id)
    if (!settings?.access_token) return false
    const paid = await isAsaasPaymentPaid({ accessToken: settings.access_token, environment: settings.environment }, payment.provider_charge_id)
    if (!paid) return false
  }
  await db.from('school_application_payments')
    .update({ status: 'paid', paid_at: new Date().toISOString() })
    .eq('id', payment.id).eq('status', 'pending')
  return true
}

export async function latestPaidPayment(db: AdminClient, applicationId: string): Promise<SchoolPaymentRow | null> {
  const { data } = await db.from('school_application_payments')
    .select('*').eq('application_id', applicationId).eq('status', 'paid')
    .order('paid_at', { ascending: false }).limit(1).maybeSingle()
  return (data as SchoolPaymentRow | null) ?? null
}
