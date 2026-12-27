import QRCode from 'qrcode'
import { createAsaasPixCharge, fetchAsaasPaymentPaid, testAsaas } from './asaas'
import { createMercadoPagoPixCharge, isMercadoPagoPaymentPaid, testMercadoPago } from './mercado-pago'
import { createPagBankPixCharge, isPagBankOrderPaid, testPagBank } from './pagbank'
import { createBacenPixCharge, isBacenChargePaid, testBacenPix } from './bacenPix'
import { createStripeCheckout, isStripeSessionPaid, testStripe } from './stripe'
import { createPayPalOrder, settlePayPalOrder, testPayPal } from './paypal'
import type { PaymentProviderId, ProviderCredentials } from './providers'
import type { ChargePayer, PixChargeResult } from './types'

// Uma porta só para todas as plataformas de providers.ts: criar a cobrança,
// saber se foi paga, testar a conexão e ler o aviso (webhook).

export type GatewayChargeInput = {
  amount: number
  description: string
  /** id do pagamento no SISGO */
  paymentId: string
  payer: ChargePayer
  /** Para onde a pessoa volta depois de pagar na página da plataforma. */
  returnUrl: string
  notificationUrl: string
}

export type GatewayCharge = {
  chargeId: string
  copyPaste: string | null
  qrBase64: string | null
  checkoutUrl: string | null
  expiresAt: string | null
}

const HOUR = 3600_000

function saoPauloToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

async function pixCharge(p: { chargeId: string; copyPaste: string | null; qrBase64?: string | null; expiresAt: string | null }): Promise<GatewayCharge> {
  if (!p.chargeId || !p.copyPaste) throw new Error('A plataforma de pagamento não devolveu o código Pix.')
  // Nem toda plataforma manda a imagem: o QR é o próprio copia e cola.
  const qrBase64 = p.qrBase64 || (await QRCode.toDataURL(p.copyPaste, { width: 448, margin: 1 })).split(',')[1]
  return { chargeId: p.chargeId, copyPaste: p.copyPaste, qrBase64, checkoutUrl: null, expiresAt: p.expiresAt }
}

const fromPix = (r: PixChargeResult, expiresAt: string | null) =>
  pixCharge({ chargeId: r.providerChargeId, copyPaste: r.pixCopyPaste, qrBase64: r.pixQrCodeBase64, expiresAt })

export async function createGatewayCharge(provider: PaymentProviderId, c: ProviderCredentials, input: GatewayChargeInput): Promise<GatewayCharge> {
  const reference = `school_payment_${input.paymentId}`
  const inHours = (h: number) => new Date(Date.now() + h * HOUR)
  const pixExpiry = inHours(24).toISOString()
  const pix = {
    accessToken: c.access_token,
    environment: c.environment === 'sandbox' ? 'sandbox' as const : 'production' as const,
    customerId: input.payer.email,
    amount: input.amount,
    dueDate: saoPauloToday(),
    description: input.description,
    externalReference: reference,
    expiresAt: pixExpiry,
    notificationUrl: input.notificationUrl,
    payer: input.payer,
  }
  switch (provider) {
    case 'asaas':
      return fromPix(await createAsaasPixCharge({ ...pix, customerId: c.default_customer_id, externalReference: `school_payment:${input.paymentId}` }), null)
    case 'mercado_pago':
      return fromPix(await createMercadoPagoPixCharge(pix), pixExpiry)
    case 'pagbank':
      if (!input.payer.taxId) throw new Error('Para pagar por aqui é preciso informar o CPF em "Seus dados". Sem CPF, fale com a organização do evento.')
      return fromPix(await createPagBankPixCharge(pix), pixExpiry)
    case 'efi':
    case 'sicredi': {
      const r = await createBacenPixCharge(provider, c, { paymentId: input.paymentId, amount: input.amount, description: input.description, expiresInSeconds: 24 * 3600 })
      return pixCharge({ ...r, expiresAt: pixExpiry })
    }
    case 'stripe': {
      const expiresAt = inHours(23)
      const r = await createStripeCheckout(c, { amount: input.amount, description: input.description, reference, email: input.payer.email, returnUrl: input.returnUrl, expiresAt })
      return { ...r, copyPaste: null, qrBase64: null, expiresAt: expiresAt.toISOString() }
    }
    case 'paypal': {
      // A ordem do PayPal vence em algumas horas: depois de 3 h gera outra.
      const r = await createPayPalOrder(c, { amount: input.amount, description: input.description, reference, returnUrl: input.returnUrl })
      return { ...r, copyPaste: null, qrBase64: null, expiresAt: inHours(3).toISOString() }
    }
  }
}

/** Pergunta à plataforma se a cobrança foi paga (no PayPal, captura a aprovada). Falha de rede lança erro. */
export async function isGatewayChargePaid(provider: PaymentProviderId, c: ProviderCredentials, chargeId: string): Promise<boolean> {
  const environment = c.environment === 'sandbox' ? 'sandbox' as const : 'production' as const
  switch (provider) {
    case 'asaas': return fetchAsaasPaymentPaid({ accessToken: c.access_token, environment }, chargeId)
    case 'mercado_pago': return isMercadoPagoPaymentPaid(c.access_token, chargeId)
    case 'pagbank': return isPagBankOrderPaid({ accessToken: c.access_token, environment }, chargeId)
    case 'efi':
    case 'sicredi': return isBacenChargePaid(provider, c, chargeId)
    case 'stripe': return isStripeSessionPaid(c, chargeId)
    case 'paypal': return settlePayPalOrder(c, chargeId)
  }
}

/** Confere as credenciais sem criar cobrança. Lança erro com o motivo. */
export async function testGatewayConnection(provider: PaymentProviderId, c: ProviderCredentials): Promise<void> {
  const environment = c.environment === 'sandbox' ? 'sandbox' as const : 'production' as const
  switch (provider) {
    case 'asaas': return testAsaas({ accessToken: c.access_token, environment, customerId: c.default_customer_id })
    case 'mercado_pago': return testMercadoPago(c.access_token)
    case 'pagbank': return testPagBank({ accessToken: c.access_token, environment })
    case 'efi':
    case 'sicredi': return testBacenPix(provider, c)
    case 'stripe': return testStripe(c)
    case 'paypal': return testPayPal(c)
  }
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})

/**
 * Cobranças citadas no aviso da plataforma. O aviso só diz QUAL olhar: quem
 * confirma o pagamento é a consulta à plataforma, então um aviso falso não paga nada.
 */
export function chargeIdsFromWebhook(provider: PaymentProviderId, payload: unknown, query: URLSearchParams): string[] {
  const body = rec(payload)
  const resource = rec(body.resource)
  const found: unknown[] = (() => {
    switch (provider) {
      case 'asaas': return [rec(body.payment).id]
      case 'mercado_pago': return [rec(body.data).id, query.get('data.id'), query.get('id')]
      case 'pagbank': return [body.id]
      case 'efi':
      case 'sicredi': return (Array.isArray(body.pix) ? body.pix : []).map(p => rec(p).txid)
      case 'stripe': return [rec(rec(body.data).object).id]
      case 'paypal': return [rec(rec(resource.supplementary_data).related_ids).order_id, resource.id]
    }
  })()
  const ids = found.filter(v => typeof v === 'string' || typeof v === 'number').map(String).filter(v => v && v.length <= 200)
  return [...new Set(ids)].slice(0, 20)
}
