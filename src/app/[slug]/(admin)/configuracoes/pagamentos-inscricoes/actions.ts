'use server'

import { revalidatePath } from 'next/cache'
import { registerBacenWebhook } from '@/lib/payments/bacenPix'
import { testGatewayConnection } from '@/lib/payments/gateway'
import { getPaymentProvider, missingFields, type ProviderCredentials } from '@/lib/payments/providers'
import { getSchoolPaymentSettings, paymentWebhookUrl } from '@/lib/school/eventPayments'
import { findRule, loadReceivingRules, parseUnitKey, unitKey, unitName } from '@/lib/finance/receiving'
import { requirePaymentManager } from './auth'

export type SaveState = { tone: 'success' | 'warning' | 'error'; message: string } | null

const MAX_FILE = 100 * 1024

const reason = (err: unknown) => (err instanceof Error ? err.message : 'a plataforma não respondeu.')

/**
 * Salva os dados e testa a conexão na hora. Se a plataforma recusar, guarda o
 * que foi digitado mas deixa desligado: ninguém descobre o erro na hora de pagar.
 * `unit` nulo = plataforma da base; senão, a da escola/ministério (receiving_rules).
 */
export async function salvarPlataforma(slug: string, unit: string | null, _prev: SaveState, fd: FormData): Promise<SaveState> {
  const ctx = await requirePaymentManager(slug)
  if (!ctx) return { tone: 'error', message: 'Você não tem acesso a esta configuração.' }
  const provider = getPaymentProvider(fd.get('provider'))
  if (!provider) return { tone: 'error', message: 'Escolha a plataforma de pagamento.' }

  const target = unit ? parseUnitKey(unit) : null
  if (unit && !(target && await unitName(ctx.db, ctx.orgId, target))) return { tone: 'error', message: 'Escola ou ministério não encontrado.' }
  const current = target
    ? findRule(await loadReceivingRules(ctx.db, ctx.orgId), target)
    : await getSchoolPaymentSettings(ctx.db, ctx.orgId)
  const saved = current?.credentials[provider.id] ?? {}
  const credentials: ProviderCredentials = {
    environment: provider.hasEnvironment && fd.get('environment') === 'sandbox' ? 'sandbox' : 'production',
  }
  for (const field of provider.fields) {
    const raw = fd.get(field.key)
    let value = ''
    if (field.type === 'file') {
      if (raw instanceof File && raw.size > 0) {
        if (raw.size > MAX_FILE) return { tone: 'error', message: `${field.label}: o arquivo é grande demais para um certificado.` }
        value = Buffer.from(await raw.arrayBuffer()).toString('base64')
      }
    } else {
      value = String(raw ?? '').trim().slice(0, 2000)
    }
    // Segredo em branco = manter o que já estava salvo.
    if (!value && field.type !== 'text') value = saved[field.key] ?? ''
    if (value) credentials[field.key] = value
  }

  const wantsEnabled = fd.get('enabled') === 'on'
  const missing = missingFields(provider, credentials)
  let failure: string | null = null
  if (!missing.length) {
    try {
      await testGatewayConnection(provider.id, credentials)
    } catch (err) {
      failure = reason(err)
    }
  }
  const enabled = wantsEnabled && !missing.length && !failure

  const values = {
    organization_id: ctx.orgId,
    provider: provider.id,
    credentials: { ...(current?.credentials ?? {}), [provider.id]: credentials },
    webhook_token: current?.webhook_token || crypto.randomUUID().replace(/-/g, ''),
    enabled,
    updated_at: new Date().toISOString(),
  }
  const { error } = target
    ? await ctx.db.from('receiving_rules').upsert(
      { ...values, school_id: target.schoolId, ministry_id: target.ministryId, updated_by: ctx.userId },
      { onConflict: 'organization_id,school_id,ministry_id' })
    : await ctx.db.from('school_payment_settings').upsert(values)
  if (error) return { tone: 'error', message: 'Não foi possível salvar. Tente de novo.' }
  revalidatePath(target ? `/${slug}/financeiro/repasses/${unitKey(target)}` : `/${slug}/configuracoes/pagamentos-inscricoes`)

  if (missing.length) return { tone: 'warning', message: `Dados salvos, mas o pagamento automático está desligado. Falta: ${missing.map(f => f.label).join(', ')}.` }
  if (failure) return { tone: 'warning', message: `Dados salvos, mas o pagamento automático está desligado porque a conexão falhou. ${failure}` }

  if ((provider.id === 'efi' || provider.id === 'sicredi') && fd.get('register_webhook') === 'on') {
    try {
      await registerBacenWebhook(provider.id, credentials, paymentWebhookUrl(provider.id))
    } catch (err) {
      return { tone: 'warning', message: `Dados salvos e conexão conferida, mas o aviso de pagamento não foi cadastrado. ${reason(err)}` }
    }
  }
  return {
    tone: 'success',
    message: enabled
      ? `Conexão com ${provider.name} conferida. O pagamento automático está ligado.`
      : `Conexão com ${provider.name} conferida e dados salvos. O pagamento automático está desligado.`,
  }
}
