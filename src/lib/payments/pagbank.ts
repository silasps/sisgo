import type { PixChargeInput, PixChargeResult } from './types'

export async function createPagBankPixCharge(input: PixChargeInput): Promise<PixChargeResult> {
  const baseUrl = input.environment === 'production'
    ? 'https://api.pagseguro.com'
    : 'https://sandbox.api.pagseguro.com'
  const response = await pagBankRequest<Record<string, unknown>>(`${baseUrl}/orders`, input.accessToken, {
    method: 'POST',
    body: JSON.stringify({
      reference_id: input.externalReference,
      customer: {
        name: input.payer?.name || input.customerId || 'Consumidor SISGO',
        ...(input.payer ? { email: input.payer.email, tax_id: input.payer.taxId } : {}),
      },
      items: [{
        name: input.description.slice(0, 100),
        quantity: 1,
        unit_amount: Math.round(input.amount * 100),
      }],
      qr_codes: [{
        amount: {
          value: Math.round(input.amount * 100),
        },
        expiration_date: input.expiresAt ?? new Date(`${input.dueDate}T23:59:59-03:00`).toISOString(),
      }],
      ...(input.notificationUrl ? { notification_urls: [input.notificationUrl] } : {}),
    }),
  })

  const qrCode = Array.isArray(response.qr_codes) ? getRecord(response.qr_codes[0]) : {}
  const links = Array.isArray(qrCode.links) ? qrCode.links.map(getRecord) : []
  const textLink = links.find(link => link.media === 'text/plain')
  const imageLink = links.find(link => link.media === 'image/png')
  const pixCopyPaste = asString(qrCode.text) ?? await fetchText(asString(textLink?.href), input.accessToken)
  const pngBase64 = await fetchImageBase64(asString(imageLink?.href), input.accessToken)

  return {
    providerChargeId: String(response.id ?? ''),
    pixCopyPaste,
    pixQrCodeBase64: pngBase64,
    invoiceUrl: asString(getRecord((Array.isArray(response.links) ? response.links : []).map(getRecord).find(link => link.rel === 'SELF')).href),
    expiresAt: asString(qrCode.expiration_date),
    rawResponse: response,
  }
}

type PagBankAccess = { accessToken: string; environment: 'sandbox' | 'production' }

function orderUrl(environment: PagBankAccess['environment'], orderId: string) {
  const baseUrl = environment === 'production' ? 'https://api.pagseguro.com' : 'https://sandbox.api.pagseguro.com'
  return `${baseUrl}/orders/${encodeURIComponent(orderId)}`
}

export async function isPagBankOrderPaid(access: PagBankAccess, orderId: string): Promise<boolean> {
  const order = await pagBankRequest<{ charges?: { status?: string }[] }>(orderUrl(access.environment, orderId), access.accessToken, { signal: AbortSignal.timeout(8000) })
  return !!order.charges?.some(charge => charge.status === 'PAID')
}

/** O PagBank não tem consulta só da conta: pede um pedido que não existe e olha se a recusa foi do token. */
export async function testPagBank(access: PagBankAccess): Promise<void> {
  const res = await fetch(orderUrl(access.environment, 'ORDE_00000000-0000-0000-0000-000000000000'), {
    headers: { accept: 'application/json', authorization: `Bearer ${access.accessToken}` },
    signal: AbortSignal.timeout(8000),
  })
  if (res.status === 401 || res.status === 403) throw new Error('PagBank: o token foi recusado, é de outro ambiente ou a conta ainda não tem a API de Pedidos liberada.')
  if (res.status >= 500) throw new Error('PagBank: o serviço não respondeu agora. Tente de novo em alguns minutos.')
}

async function pagBankRequest<T>(url: string, accessToken: string, init: RequestInit = {}) {
  const response = await fetch(url, {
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
    throw new Error(asString(payload.message) || `Falha ao chamar PagBank (${response.status}).`)
  }
  return payload as T
}

async function fetchText(url: string | null, accessToken: string) {
  if (!url) return null
  const response = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` } })
  return response.ok ? response.text() : null
}

async function fetchImageBase64(url: string | null, accessToken: string) {
  if (!url) return null
  const response = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` } })
  if (!response.ok) return null
  const buffer = Buffer.from(await response.arrayBuffer())
  return buffer.toString('base64')
}

function getRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function asString(value: unknown) {
  return typeof value === 'string' ? value : null
}
