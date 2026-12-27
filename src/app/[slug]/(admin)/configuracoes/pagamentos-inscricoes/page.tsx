import { notFound } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { getPaymentProvider, PAYMENT_PROVIDERS, type PaymentProviderId } from '@/lib/payments/providers'
import { gatewayReady, getSchoolPaymentSettings, paymentWebhookUrl } from '@/lib/school/eventPayments'
import { requirePaymentManager } from './auth'
import { PlataformaForm, type SavedProvider } from './PlataformaForm'

type Props = { params: Promise<{ slug: string }> }

// Plataforma que recebe os eventos com "Pagamento automático". O que cada uma
// pede está em lib/payments/providers.ts. Sem plataforma pronta, os
// formulários usam o Pix manual com comprovante.
export default async function PagamentosInscricoesPage({ params }: Props) {
  const { slug } = await params
  const auth = await requirePaymentManager(slug)
  if (!auth) notFound()
  const settings = await getSchoolPaymentSettings(auth.db, auth.orgId)
  const active = settings ? getPaymentProvider(settings.provider) : null
  const ready = gatewayReady(settings)
  const testing = ready && !!active?.hasEnvironment && settings.credentials[active.id]?.environment === 'sandbox'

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
  const webhookUrls = Object.fromEntries(PAYMENT_PROVIDERS.map(p => [p.id, paymentWebhookUrl(p.id)])) as Record<PaymentProviderId, string>

  return (
    <main className="p-4 md:p-6 max-w-2xl space-y-5">
      <div>
        <Link href={auth.back.href} className="text-xs text-gray-400 hover:text-gray-700">← {auth.back.label}</Link>
        <h1 className="text-xl font-bold text-gray-900 mt-1">Pagamento automático nas inscrições</h1>
        <p className="text-sm text-gray-500 mt-1">
          Nos eventos que escolherem &ldquo;Pagamento automático&rdquo; no Formulário do evento, a pessoa paga pela plataforma da
          base e a inscrição é enviada sozinha, sem comprovante. Sem plataforma pronta, o formulário usa o Pix manual com comprovante.
        </p>
      </div>

      <p className={`text-sm rounded-lg px-3 py-2 border ${ready && !testing ? 'text-green-800 bg-green-50 border-green-200' : 'text-amber-800 bg-amber-50 border-amber-200'}`}>
        {testing
          ? `${active?.name} está ligado em modo de testes: as inscrições são enviadas sem receber dinheiro de verdade.`
          : ready
            ? `Pronto: os eventos recebem por ${active?.name}.`
            : active
              ? `O pagamento automático está desligado. Complete os dados de ${active.name} e marque para usar.`
              : 'Nenhuma plataforma configurada. Escolha abaixo a que a base usa.'}
      </p>

      <PlataformaForm slug={slug} activeProvider={active?.id ?? ''} enabled={settings?.enabled ?? false}
        saved={saved} webhookUrls={webhookUrls} webhookToken={settings?.webhook_token ?? null} />
    </main>
  )
}
