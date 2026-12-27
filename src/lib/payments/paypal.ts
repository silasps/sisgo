import { cachedToken } from './tokenCache'
import type { ProviderCredentials } from './providers'

// PayPal Orders v2: a pessoa aprova na página do PayPal e o SISGO captura.
// Aprovado ainda não é pago — só a captura concluída conta.

type Order = {
  id?: string
  status?: string
  links?: { rel?: string; href?: string }[]
  purchase_units?: { payments?: { captures?: { status?: string }[] } }[]
}

function baseUrl(c: ProviderCredentials) {
  return c.environment === 'sandbox' ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com'
}

function accessToken(c: ProviderCredentials) {
  return cachedToken(['paypal', baseUrl(c), c.client_id, c.client_secret], async () => {
    const res = await fetch(`${baseUrl(c)}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${c.client_id}:${c.client_secret}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(12000),
    })
    const json = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error_description?: string }
    if (!res.ok || !json.access_token) throw new Error(`PayPal: ${json.error_description ?? `falha na chamada (${res.status})`}`)
    return { token: json.access_token, expiresIn: Number(json.expires_in ?? 600) }
  })
}

async function paypalRequest<T>(c: ProviderCredentials, path: string, init?: { body: unknown; requestId: string }): Promise<T> {
  const res = await fetch(`${baseUrl(c)}${path}`, {
    method: init ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${await accessToken(c)}`,
      'content-type': 'application/json',
      ...(init ? { 'paypal-request-id': init.requestId, prefer: 'return=representation' } : {}),
    },
    body: init ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(12000),
  })
  const json = await res.json().catch(() => ({})) as { message?: string; details?: { description?: string }[] }
  if (!res.ok) throw new Error(`PayPal: ${json.details?.[0]?.description ?? json.message ?? `falha na chamada (${res.status})`}`)
  return json as T
}

export async function createPayPalOrder(c: ProviderCredentials, input: { amount: number; description: string; reference: string; returnUrl: string }) {
  const order = await paypalRequest<Order>(c, '/v2/checkout/orders', {
    requestId: input.reference,
    body: {
      intent: 'CAPTURE',
      purchase_units: [{
        custom_id: input.reference,
        description: input.description.slice(0, 127),
        amount: { currency_code: 'BRL', value: input.amount.toFixed(2) },
      }],
      payment_source: {
        paypal: {
          experience_context: {
            return_url: input.returnUrl,
            cancel_url: input.returnUrl,
            user_action: 'PAY_NOW',
            shipping_preference: 'NO_SHIPPING',
          },
        },
      },
    },
  })
  const url = order.links?.find(l => l.rel === 'payer-action' || l.rel === 'approve')?.href
  if (!order.id || !url) throw new Error('O PayPal não devolveu a página de pagamento.')
  return { chargeId: order.id, checkoutUrl: url }
}

function captured(order: Order): boolean {
  return !!order.purchase_units?.some(u => u.payments?.captures?.some(cap => cap.status === 'COMPLETED'))
}

/** Aprovada e ainda não capturada → captura agora (repetir é seguro: mesmo request-id). */
export async function settlePayPalOrder(c: ProviderCredentials, orderId: string): Promise<boolean> {
  const path = `/v2/checkout/orders/${encodeURIComponent(orderId)}`
  const order = await paypalRequest<Order>(c, path)
  if (order.status !== 'APPROVED') return captured(order)
  try {
    return captured(await paypalRequest<Order>(c, `${path}/capture`, { requestId: `capture-${orderId}`, body: {} }))
  } catch (err) {
    // O webhook e a tela podem capturar juntos: quem perdeu confere o resultado.
    if (captured(await paypalRequest<Order>(c, path))) return true
    throw err
  }
}

export async function testPayPal(c: ProviderCredentials): Promise<void> {
  await accessToken(c)
}
