import { getPaymentProvider, PAYMENT_PROVIDERS, type PaymentProviderId } from '@/lib/payments/providers'
import { paymentWebhookUrl, type SchoolPaymentSettings } from '@/lib/school/eventPayments'
import type { SavedProvider } from './PlataformaForm'

/** O que o formulário da plataforma (base ou unidade) pode ver: segredo nunca vai para a tela, só o nome do campo. */
export function platformFormProps(settings: Pick<SchoolPaymentSettings, 'provider' | 'credentials' | 'webhook_token' | 'enabled'> | null) {
  const saved: Partial<Record<PaymentProviderId, SavedProvider>> = {}
  for (const p of PAYMENT_PROVIDERS) {
    const c = settings?.credentials[p.id]
    if (!c) continue
    saved[p.id] = {
      environment: c.environment ?? 'production',
      values: Object.fromEntries(p.fields.filter(f => f.type === 'text').map(f => [f.key, c[f.key] ?? ''])),
      secrets: p.fields.filter(f => f.type !== 'text' && c[f.key]).map(f => f.key),
    }
  }
  return {
    activeProvider: getPaymentProvider(settings?.provider)?.id ?? '',
    enabled: settings?.enabled ?? false,
    saved,
    webhookUrls: Object.fromEntries(PAYMENT_PROVIDERS.map(p => [p.id, paymentWebhookUrl(p.id)])) as Record<PaymentProviderId, string>,
    webhookToken: settings?.webhook_token ?? null,
  }
}
