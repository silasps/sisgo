import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { gatewayReady, getSchoolPaymentSettings } from '@/lib/school/eventPayments'

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ saved?: string }> }

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sisgomission.com').replace(/\/$/, '')

async function requireManager(slug: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) return null
  const { role } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  return isManagementRole(role) ? { db, orgId: org.id } : null
}

// Gateway (Asaas) das inscrições de evento com "Pix automático". Sem ele
// pronto, os formulários usam o Pix manual com comprovante.
export default async function PagamentosInscricoesPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { saved } = await searchParams
  const auth = await requireManager(slug)
  if (!auth) notFound()
  const settings = await getSchoolPaymentSettings(auth.db, auth.orgId)
  const ready = gatewayReady(settings)

  async function salvar(fd: FormData) {
    'use server'
    const ctx = await requireManager(slug)
    if (!ctx) return
    const current = await getSchoolPaymentSettings(ctx.db, ctx.orgId)
    await ctx.db.from('school_payment_settings').upsert({
      organization_id: ctx.orgId,
      provider: 'asaas',
      environment: fd.get('environment') === 'sandbox' ? 'sandbox' : 'production',
      access_token: String(fd.get('access_token') ?? '').trim() || current?.access_token || null,
      default_customer_id: String(fd.get('default_customer_id') ?? '').trim() || null,
      webhook_token: current?.webhook_token || crypto.randomUUID().replace(/-/g, ''),
      enabled: fd.get('enabled') === 'on',
      updated_at: new Date().toISOString(),
    })
    redirect(`/${slug}/configuracoes/pagamentos-inscricoes?saved=1`)
  }

  const input = 'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400'
  return (
    <main className="p-4 md:p-6 max-w-2xl space-y-5">
      <div>
        <Link href={`/${slug}/configuracoes`} className="text-xs text-gray-400 hover:text-gray-700">← Configurações</Link>
        <h1 className="text-xl font-bold text-gray-900 mt-1">Pix automático nas inscrições</h1>
        <p className="text-sm text-gray-500 mt-1">
          Com o gateway pronto, os eventos que escolherem &ldquo;Pix automático&rdquo; no Formulário do evento mostram um QR Code
          de Pix. Quando o pagamento cai, a inscrição é enviada sozinha, sem comprovante. Sem gateway, o formulário usa o Pix
          manual com comprovante.
        </p>
      </div>

      {saved && <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">Configuração salva.</p>}
      <p className={`text-sm rounded-lg px-3 py-2 border ${ready ? 'text-green-800 bg-green-50 border-green-200' : 'text-amber-800 bg-amber-50 border-amber-200'}`}>
        {ready ? 'Gateway pronto: o Pix automático está disponível para os eventos.' : 'Gateway ainda não está pronto: ative e preencha a API Key e o Customer ID.'}
      </p>

      <form action={salvar} className="bg-white rounded-xl border border-gray-200 p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="sm:col-span-2 flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-700">
          <input type="checkbox" name="enabled" defaultChecked={settings?.enabled ?? false} className="w-4 h-4 accent-brand-500" />
          Usar o Pix automático nas inscrições de evento
        </label>
        <div>
          <label className="text-xs text-gray-500 mb-1 block">Ambiente</label>
          <select name="environment" defaultValue={settings?.environment ?? 'production'} className={input}>
            <option value="production">Produção (recebe de verdade)</option>
            <option value="sandbox">Sandbox (testes)</option>
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-500 mb-1 block">ID do cliente padrão (Customer ID)</label>
          <input name="default_customer_id" defaultValue={settings?.default_customer_id ?? ''} placeholder="cus_000000000000" className={`${input} font-mono`} />
        </div>
        <div className="sm:col-span-2">
          <label className="text-xs text-gray-500 mb-1 block">
            API Key do Asaas {settings?.access_token && <span className="text-green-600">(já salva, deixe em branco para manter)</span>}
          </label>
          <input name="access_token" type="password" autoComplete="off" placeholder={settings?.access_token ? '••••••••••••' : '$aact_...'} className={`${input} font-mono`} />
        </div>
        <div className="sm:col-span-2">
          <SubmitButton pendingText="Salvando…" className="px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg">
            Salvar
          </SubmitButton>
        </div>
      </form>

      <div className="bg-white rounded-xl border border-gray-200 p-5 text-sm text-gray-700 space-y-2">
        <h2 className="font-semibold text-gray-900">Webhook (confirmação instantânea)</h2>
        <ol className="list-decimal pl-5 space-y-1 text-xs text-gray-600">
          <li>Salve a configuração acima: o token do webhook é gerado sozinho.</li>
          <li>
            No Asaas, em <strong>Integrações → Webhooks</strong>, crie um webhook de <strong>cobranças</strong> apontando para:
            <div className="mt-1 font-mono text-[11px] bg-gray-100 rounded px-2 py-1.5 break-all">{SITE}/api/payments/school-applications/webhook</div>
          </li>
          <li>
            No campo <strong>Token de autenticação</strong>, cole:
            <div className="mt-1 font-mono text-[11px] bg-gray-100 rounded px-2 py-1.5 break-all">{settings?.webhook_token ?? 'salve a configuração para gerar'}</div>
          </li>
        </ol>
        <p className="text-xs text-gray-500">
          Mesmo sem o webhook, a tela do Pix confere o pagamento direto no Asaas a cada poucos segundos. O webhook garante o envio
          mesmo se a pessoa fechar a tela depois de pagar.
        </p>
      </div>
    </main>
  )
}
