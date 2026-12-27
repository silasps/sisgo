import type { createAdminClient } from '@/lib/supabase/admin'
import { createGatewayCharge, isGatewayChargePaid } from '@/lib/payments/gateway'
import { getPaymentProvider, missingFields, type PaymentProviderId, type ProviderCredentials } from '@/lib/payments/providers'
import type { ChargePayer } from '@/lib/payments/types'
import type { EventFormConfig } from '@/lib/school/eventForm'

type AdminClient = ReturnType<typeof createAdminClient>

// Pagamento automático das inscrições de evento (migrations 191 e 206). O
// organizador escolhe "automático" no formulário do evento; vale só se a base
// tiver uma plataforma pronta em Configurações. Senão, o formulário usa o Pix
// manual com comprovante, como antes.

export type SchoolPaymentSettings = {
  organization_id: string
  provider: string
  credentials: Partial<Record<PaymentProviderId, ProviderCredentials>>
  webhook_token: string | null
  enabled: boolean
}

export type SchoolPaymentRow = {
  id: string
  application_id: string
  organization_id: string
  amount: number
  provider: string
  provider_charge_id: string | null
  pix_copy_paste: string | null
  pix_qr_base64: string | null
  checkout_url: string | null
  expires_at: string | null
  status: 'pending' | 'paid' | 'cancelled'
  paid_at: string | null
  created_at: string
}

export async function getSchoolPaymentSettings(db: AdminClient, organizationId: string): Promise<SchoolPaymentSettings | null> {
  const { data } = await db.from('school_payment_settings').select('*').eq('organization_id', organizationId).maybeSingle()
  return data ? { ...(data as SchoolPaymentSettings), credentials: (data.credentials as SchoolPaymentSettings['credentials'] | null) ?? {} } : null
}

/** Ligado e com todos os campos que a plataforma escolhida pede. */
export function gatewayReady(s: SchoolPaymentSettings | null): s is SchoolPaymentSettings {
  const provider = getPaymentProvider(s?.provider)
  return !!(s?.enabled && provider && missingFields(provider, s.credentials[provider.id]).length === 0)
}

// Endereço público com www: o domínio sem www responde com redirecionamento,
// e as plataformas não seguem redirecionamento em webhook.
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.sisgomission.com').replace(/\/$/, '')

export function paymentWebhookUrl(provider: PaymentProviderId): string {
  return `${SITE}/api/payments/school-applications/webhook?provider=${provider}`
}

/** O evento cobra pelo pagamento automático? (escolhido pelo organizador e gateway pronto na base). */
export async function automaticPaymentReady(db: AdminClient, organizationId: string, config: EventFormConfig | null): Promise<boolean> {
  if (config?.payment_mode !== 'automatico') return false
  return gatewayReady(await getSchoolPaymentSettings(db, organizationId))
}

const REUSE_HOURS = 20

function reusable(row: SchoolPaymentRow, provider: string): boolean {
  if (row.provider !== provider || !(row.pix_copy_paste || row.checkout_url)) return false
  return !row.expires_at || new Date(row.expires_at).getTime() > Date.now() + 5 * 60_000
}

/** Cobrança da inscrição: reaproveita a pendente de mesmo valor (recarregar a tela não gera outra). */
export async function getOrCreateEventCharge(db: AdminClient, params: {
  organizationId: string
  applicationId: string
  amount: number
  description: string
  payer: ChargePayer
  returnPath: string
}): Promise<SchoolPaymentRow> {
  const settings = await getSchoolPaymentSettings(db, params.organizationId)
  const provider = getPaymentProvider(settings?.provider)
  const credentials = provider && settings?.credentials[provider.id]
  if (!gatewayReady(settings) || !provider || !credentials) throw new Error('O pagamento automático não está configurado nesta base.')
  const amount = Number(params.amount.toFixed(2))
  const since = new Date(Date.now() - REUSE_HOURS * 3600_000).toISOString()
  const { data: pending } = await db.from('school_application_payments')
    .select('*').eq('application_id', params.applicationId).eq('status', 'pending').gte('created_at', since)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  const current = pending as SchoolPaymentRow | null
  if (current && Number(current.amount) === amount) {
    if (reusable(current, provider.id)) return current
    // Vencida ou de outra plataforma: antes de trocar, confere se já não foi paga.
    if (await confirmEventPayment(db, current).catch(() => false)) return { ...current, status: 'paid' }
  }
  if (current) await db.from('school_application_payments').update({ status: 'cancelled' }).eq('id', current.id).eq('status', 'pending')

  const { data: created, error } = await db.from('school_application_payments').insert({
    organization_id: params.organizationId,
    application_id: params.applicationId,
    amount,
    provider: provider.id,
  }).select('*').single()
  if (error || !created) throw new Error('Não foi possível iniciar o pagamento.')
  const charge = await createGatewayCharge(provider.id, credentials, {
    amount,
    description: params.description.slice(0, 480),
    paymentId: created.id,
    payer: params.payer,
    returnUrl: `${SITE}${params.returnPath}`,
    notificationUrl: paymentWebhookUrl(provider.id),
  })
  const { data: updated, error: updateError } = await db.from('school_application_payments').update({
    provider_charge_id: charge.chargeId,
    pix_copy_paste: charge.copyPaste,
    pix_qr_base64: charge.qrBase64,
    checkout_url: charge.checkoutUrl,
    expires_at: charge.expiresAt,
  }).eq('id', created.id).select('*').single()
  // Sem o id da cobrança gravado, o pagamento não seria reconhecido: não mostra.
  if (updateError || !updated) throw new Error('Não foi possível iniciar o pagamento.')
  return updated as SchoolPaymentRow
}

/**
 * Marca como paga (update condicional = trava: webhook e consulta da tela
 * podem chegar juntos). Devolve true se o pagamento está pago. Confere na
 * plataforma onde a cobrança foi gerada, mesmo que a base já use outra; se a
 * plataforma não responder, lança erro.
 */
export async function confirmEventPayment(db: AdminClient, payment: SchoolPaymentRow): Promise<boolean> {
  if (payment.status === 'paid') return true
  if (payment.status !== 'pending' || !payment.provider_charge_id) return false
  const settings = await getSchoolPaymentSettings(db, payment.organization_id)
  const provider = getPaymentProvider(payment.provider)
  const credentials = provider && settings?.credentials[provider.id]
  if (!provider || !credentials) return false
  if (!(await isGatewayChargePaid(provider.id, credentials, payment.provider_charge_id))) return false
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
