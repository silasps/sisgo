import type { PixChargeInput, PixChargeResult } from './types'

export async function createMercadoPagoPixCharge(input: PixChargeInput): Promise<PixChargeResult> {
  const response = await paymentRequest<Record<string, unknown>>('/v1/payments', input.accessToken, {
    method: 'POST',
    headers: {
      'x-idempotency-key': input.externalReference,
    },
    body: JSON.stringify({
      transaction_amount: Number(input.amount.toFixed(2)),
      description: input.description,
      payment_method_id: 'pix',
      external_reference: input.externalReference,
      date_of_expiration: input.expiresAt ?? new Date(`${input.dueDate}T23:59:59-03:00`).toISOString(),
      ...(input.notificationUrl ? { notification_url: input.notificationUrl } : {}),
      payer: {
        email: input.customerId.includes('@') ? input.customerId : 'pagador@sisgo.local',
        ...(input.payer?.name ? { first_name: input.payer.name } : {}),
      },
    }),
  })

  const transactionData = getRecord(getRecord(response.point_of_interaction).transaction_data)

  return {
    providerChargeId: String(response.id ?? ''),
    pixCopyPaste: asString(transactionData.qr_code),
    pixQrCodeBase64: asString(transactionData.qr_code_base64),
    invoiceUrl: asString(transactionData.ticket_url),
    expiresAt: asString(response.date_of_expiration),
    rawResponse: response,
  }
}

export async function isMercadoPagoPaymentPaid(accessToken: string, paymentId: string): Promise<boolean> {
  const payment = await paymentRequest<{ status?: string }>(`/v1/payments/${encodeURIComponent(paymentId)}`, accessToken, { signal: AbortSignal.timeout(8000) })
  return payment.status === 'approved'
}

export async function testMercadoPago(accessToken: string): Promise<void> {
  const res = await fetch('https://api.mercadopago.com/users/me', {
    headers: { authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(8000),
  })
  if (res.status === 401 || res.status === 403) throw new Error('Mercado Pago: o Access Token foi recusado. Confira se copiou o token inteiro (não a Public Key).')
  if (!res.ok) throw new Error(`Mercado Pago: o serviço não respondeu agora (${res.status}). Tente de novo em alguns minutos.`)
}

async function paymentRequest<T>(path: string, accessToken: string, init: RequestInit) {
  const response = await fetch(`https://api.mercadopago.com${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${accessToken}`,
      ...init.headers,
    },
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(asString(payload.message) || `Falha ao chamar Mercado Pago (${response.status}).`)
  }
  return payload as T
}

function getRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function asString(value: unknown) {
  return typeof value === 'string' ? value : null
}
