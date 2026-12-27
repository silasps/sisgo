import { notFound } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  asReceiver, eventUnit, feeLabel, findRule, listUnits, loadReceivingRules, resolveReceiving, unitKey,
  type ReceivableUnit,
} from '@/lib/finance/receiving'
import type { createAdminClient } from '@/lib/supabase/admin'
import { requirePaymentManager } from '../../configuracoes/pagamentos-inscricoes/auth'
import { RegraForm } from './RegraForm'

type Props = { params: Promise<{ slug: string }> }

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const PAGE = 1000

/** Saldo em aberto por unidade. Lê em páginas: a API devolve no máximo 1000 linhas e um total cortado seria dinheiro a menos. */
async function openBalances(db: ReturnType<typeof createAdminClient>, orgId: string) {
  const out = new Map<string, { schoolId: string | null; ministryId: string | null; total: number; count: number; oldest: string }>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from('unit_receipts').select('id, school_id, ministry_id, net_amount, received_on')
      .eq('organization_id', orgId).eq('receiver', 'base').is('payout_id', null).is('reversed_at', null).gt('net_amount', 0)
      .order('received_on').order('id').range(from, from + PAGE - 1)
    if (error) throw new Error('Não foi possível ler o saldo a repassar.')
    for (const r of data) {
      const unit = { schoolId: r.school_id as string | null, ministryId: r.ministry_id as string | null }
      const row = out.get(unitKey(unit)) ?? { ...unit, total: 0, count: 0, oldest: r.received_on as string }
      row.total += Number(r.net_amount)
      row.count++
      out.set(unitKey(unit), row)
    }
    if (data.length < PAGE) return out
  }
}

// Quem recebe cada pagamento e o que a base deve às escolas e aos ministérios
// (lib/finance/receiving.ts). Trabalho do dia (repassar) primeiro; a taxa e a
// chave da base por último.
export default async function RepassesPage({ params }: Props) {
  const { slug } = await params
  const auth = await requirePaymentManager(slug)
  if (!auth) notFound()
  const { db, orgId } = auth
  const base = `/${slug}/financeiro/repasses`
  const [balances, units, rules, { data: eventRows }] = await Promise.all([
    openBalances(db, orgId),
    listUnits(db, orgId),
    loadReceivingRules(db, orgId),
    db.from('schools').select('id, name, event_ministry_id, event_school_id, receive_override, school_classes(id, starts_at)')
      .eq('organization_id', orgId).eq('school_type', 'evento').eq('active', true).not('receive_override', 'is', null).order('name'),
  ])
  const baseRule = findRule(rules, null)

  // Unidade desativada com saldo continua na lista: a dívida não some.
  const known = new Map(units.map(u => [u.key, u.name]))
  const missing = [...balances].filter(([key]) => !known.has(key)).map(([, b]) => b)
  if (missing.length) {
    const ids = (k: 'schoolId' | 'ministryId') => missing.map(b => b[k]).filter((v): v is string => !!v)
    const [{ data: s }, { data: m }] = await Promise.all([
      db.from('schools').select('id, name').in('id', ids('schoolId')),
      db.from('ministries').select('id, name').in('id', ids('ministryId')),
    ])
    for (const r of s ?? []) known.set(unitKey({ schoolId: r.id, ministryId: null }), `${r.name} (desativada)`)
    for (const r of m ?? []) known.set(unitKey({ schoolId: null, ministryId: r.id }), `${r.name} (desativado)`)
  }
  const owed = [...balances].sort((a, b) => b[1].total - a[1].total)
  const total = owed.reduce((sum, [, b]) => sum + b.total, 0)

  const describe = (u: ReceivableUnit) => {
    const r = resolveReceiving(rules, u, null)
    if (r.receiver === 'own') return 'Recebe direto'
    return `A base recebe e repassa (${feeLabel(r.feePercent, r.feeFixed)})`
  }
  type EventRow = { id: string; name: string; event_ministry_id: string | null; event_school_id: string | null; receive_override: string; school_classes: { id: string; starts_at: string | null }[] }
  const exceptions = ((eventRows ?? []) as unknown as EventRow[]).filter(e => eventUnit(e))

  return (
    <main className="p-4 md:p-6 space-y-6 max-w-4xl">
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">A repassar{total > 0 && `: ${fmt(total)}`}</h2>
          <p className="text-sm text-gray-500">O que a base recebeu por escolas e ministérios e ainda não passou para eles, já sem a taxa.</p>
        </div>
        {owed.length ? (
          <ul className="rounded-xl border border-gray-200 bg-white divide-y divide-gray-100 overflow-hidden">
            {owed.map(([key, b]) => (
              <li key={key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900">{known.get(key) ?? 'Unidade'}</p>
                  <p className="text-xs text-gray-500">
                    {b.count} {b.count === 1 ? 'pagamento' : 'pagamentos'}, desde {new Date(`${b.oldest}T00:00:00`).toLocaleDateString('pt-BR')}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold text-gray-900">{fmt(b.total)}</span>
                  <Link href={`${base}/${key}`} className="inline-flex min-h-11 items-center rounded-lg bg-brand-500 hover:bg-brand-600 px-4 text-sm font-medium text-white">Repassar</Link>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Nada a repassar agora" description="Quando a base receber uma inscrição de evento ou uma cobrança de uma escola ou ministério, o valor devido aparece aqui." />
        )}
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Quem recebe</h2>
          <p className="text-sm text-gray-500">O padrão de cada escola e ministério. Dá para mudar só num evento (em Configurar o evento) ou só numa cobrança (ao criar).</p>
        </div>
        {(['escola', 'ministerio'] as const).map(kind => {
          const list = units.filter(u => u.kind === kind)
          const direct = list.filter(u => findRule(rules, u)?.receiver === 'own').length
          return (
            <details key={kind} className="rounded-xl border border-gray-200 bg-white overflow-hidden">
              <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-gray-900 hover:bg-gray-50">
                {kind === 'escola' ? 'Escolas' : 'Ministérios'} ({list.length})
                <span className="ml-2 font-normal text-gray-500">{direct ? `${direct} ${direct === 1 ? 'recebe' : 'recebem'} direto` : `a base recebe por ${kind === 'escola' ? 'todas' : 'todos'}`}</span>
              </summary>
              <ul className="divide-y divide-gray-100 border-t border-gray-100">
                {list.map(u => (
                  <li key={u.key}>
                    <Link href={`${base}/${u.key}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-gray-900">{u.name}</span>
                        <span className="block text-xs text-gray-500">{describe(u)}</span>
                      </span>
                      <span className="text-xs font-semibold text-brand-700 shrink-0">Abrir →</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )
        })}
        {exceptions.length > 0 && (
          <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
            <h3 className="px-4 py-3 text-sm font-semibold text-gray-900 border-b border-gray-100">Eventos fora do padrão</h3>
            <ul className="divide-y divide-gray-100">
              {exceptions.map(e => {
                const edition = [...e.school_classes].sort((a, b) => (b.starts_at ?? '').localeCompare(a.starts_at ?? ''))[0]
                const unit = eventUnit(e)!
                const text = `${known.get(unitKey(unit)) ?? 'Unidade'}: ${asReceiver(e.receive_override) === 'own' ? 'recebe direto neste evento' : 'a base recebe e repassa neste evento'}`
                return (
                  <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-gray-900">{e.name}</span>
                      <span className="block text-xs text-gray-500">{text}</span>
                    </span>
                    {edition && <Link href={`/${slug}/eventos/${edition.id}/configurar`} className="text-xs font-semibold text-brand-700 shrink-0 py-1">Mudar →</Link>}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-gray-900">Conta e taxa da base</h2>
        <div className="rounded-xl border border-gray-200 bg-white p-5 space-y-5">
          <RegraForm slug={slug} unit={null} rule={baseRule} baseRule={baseRule} />
          <p className="border-t border-gray-100 pt-4 text-sm text-gray-600">
            Para confirmar os pagamentos sozinho, sem comprovante, use uma plataforma:{' '}
            <Link href={`/${slug}/configuracoes/pagamentos-inscricoes`} className="font-semibold text-brand-700 underline">plataforma de pagamento da base</Link>.
          </p>
        </div>
      </section>
    </main>
  )
}
