import type { ProviderCredentials } from './providers'

// Stripe Checkout (página da Stripe). Sem payment_method_types: aparecem os
// meios que a base ligou no painel.

async function stripeRequest<T>(c: ProviderCredentials, path: string, form?: Record<string, string>, idempotencyKey?: string): Promise<T> {
  const res = await fetch(`https://api.stripe.com${path}`, {
    method: form ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${c.secret_key}`,
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(12000),
  })
  const json = await res.json().catch(() => ({})) as { error?: { message?: string } }
  if (!res.ok) throw new Error(`Stripe: ${json.error?.message ?? `falha na chamada (${res.status})`}`)
  return json as T
}

export async function createStripeCheckout(c: ProviderCredentials, input: {
  amount: number; description: string; reference: string; email: string; returnUrl: string; expiresAt: Date
}) {
  const session = await stripeRequest<{ id?: string; url?: string }>(c, '/v1/checkout/sessions', {
    mode: 'payment',
    success_url: input.returnUrl,
    cancel_url: input.returnUrl,
    client_reference_id: input.reference,
    expires_at: String(Math.floor(input.expiresAt.getTime() / 1000)),
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'brl',
    'line_items[0][price_data][unit_amount]': String(Math.round(input.amount * 100)),
    'line_items[0][price_data][product_data][name]': input.description.slice(0, 250),
    ...(input.email ? { customer_email: input.email } : {}),
  }, input.reference)
  if (!session.id || !session.url) throw new Error('A Stripe não devolveu a página de pagamento.')
  return { chargeId: session.id, checkoutUrl: session.url }
}

export async function isStripeSessionPaid(c: ProviderCredentials, sessionId: string): Promise<boolean> {
  const session = await stripeRequest<{ payment_status?: string }>(c, `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`)
  return session.payment_status === 'paid'
}

export async function testStripe(c: ProviderCredentials): Promise<void> {
  if (c.secret_key.startsWith('pk_')) throw new Error('Essa é a chave publicável (pk_). Use a chave secreta, que começa com sk_.')
  await stripeRequest(c, '/v1/checkout/sessions?limit=1')
}
