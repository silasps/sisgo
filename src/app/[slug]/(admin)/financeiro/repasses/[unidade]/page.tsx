import { BackLink } from '@/components/ui/BackLink'
import { notFound } from 'next/navigation'
import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'
import { EmptyState } from '@/components/ui/EmptyState'
import { loadUnitStatement, UnitPayoutList, UnitReceiptList } from '@/components/finance/UnitStatement'
import { findRule, loadReceivingRules, parseUnitKey, resolveReceiving, todayInBrazil, unitKey, unitName } from '@/lib/finance/receiving'
import { getPaymentProvider } from '@/lib/payments/providers'
import { gatewayReady } from '@/lib/school/eventPayments'
import { platformFormProps } from '../../../configuracoes/pagamentos-inscricoes/formProps'
import { PlataformaForm } from '../../../configuracoes/pagamentos-inscricoes/PlataformaForm'
import { requirePaymentManager } from '../../../configuracoes/pagamentos-inscricoes/auth'
import { desfazerRepasse, estornarRecebimento } from '../actions'
import { RegraForm } from '../RegraForm'
import { RepasseForm } from '../RepasseForm'

type Props = { params: Promise<{ slug: string; unidade: string }> }

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('pt-BR')
const SMALL = 'inline-flex min-h-6 items-center py-1 text-xs font-medium text-red-600 hover:text-red-800'

/** Uma escola ou ministério: repassar, ver o que entrou e, por último, definir quem recebe. */
export default async function RepassesUnidadePage({ params }: Props) {
  const { slug, unidade } = await params
  const auth = await requirePaymentManager(slug)
  const unit = parseUnitKey(unidade)
  if (!auth || !unit) notFound()
  const { db, orgId } = auth
  const [name, rules, statement] = await Promise.all([
    unitName(db, orgId, unit), loadReceivingRules(db, orgId), loadUnitStatement(db, orgId, unit),
  ])
  if (!name) notFound()
  const key = unitKey(unit)
  const rule = findRule(rules, unit)
  const { receiver } = resolveReceiving(rules, unit, null)
  const platformReady = gatewayReady(rule)
  const { open, recent, payouts } = statement
  const owed = open.reduce((s, r) => s + Number(r.net_amount), 0)

  return (
    <main className="p-4 md:p-6 space-y-6 max-w-3xl">
      <div>
        <BackLink href={`/${slug}/financeiro/repasses`} className="text-xs text-gray-500 hover:text-gray-700">← Recebimentos e repasses</BackLink>
        <h1 className="text-xl font-bold text-gray-900 mt-1">{name}</h1>
      </div>

      <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
        <div className="border-b border-gray-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-gray-900">A repassar: {fmt(owed)}</h2>
          {open.length > 0 && (
            <p className="text-xs text-gray-600 mt-0.5">
              {rule?.pix_key
                ? <>Pix para o repasse{rule.pix_key_type ? ` (${rule.pix_key_type})` : ''}: <strong className="select-all">{rule.pix_key}</strong>{rule.pix_beneficiary ? `, ${rule.pix_beneficiary}` : ''}</>
                : 'Chave Pix para o repasse ainda não cadastrada (mais abaixo).'}
            </p>
          )}
        </div>
        {open.length
          // A key remonta a lista depois de um repasse: nada fica desmarcado do anterior.
          ? <RepasseForm key={open.map(r => r.id).join()} slug={slug} unit={key} today={todayInBrazil()} receipts={open.map(r => ({
              id: r.id, description: r.description, net: Number(r.net_amount),
              detail: `${day(r.received_on)}${r.method ? ` · ${r.method}` : ''}${Number(r.fee_amount) > 0 ? ` · recebido ${fmt(Number(r.gross_amount))}, taxa ${fmt(Number(r.fee_amount))}` : ''}`,
            }))} />
          : <EmptyState compact title="Nada a repassar agora" description={receiver === 'own' ? 'Os pagamentos caem direto na conta desta unidade.' : 'Aparece aqui quando a base receber uma inscrição de evento ou cobrança desta unidade.'} />}
      </section>

      {payouts.length > 0 && (
        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-900">Repasses feitos</h2>
          <UnitPayoutList payouts={payouts} actions={p => (
            <form action={desfazerRepasse.bind(null, slug, key, p.id)}>
              <ConfirmSubmitButton title="Desfazer" className={SMALL}
                confirmMessage={`Desfazer o repasse de ${fmt(Number(p.amount))} de ${day(p.paid_on)}? O comprovante é apagado e os valores voltam para "A repassar". Use só se foi registrado por engano.`}>
                Desfazer
              </ConfirmSubmitButton>
            </form>
          )} />
        </section>
      )}

      {recent.length > 0 && (
        <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-900">Pagamentos recebidos</h2>
          <UnitReceiptList receipts={recent} payouts={payouts} actions={r => !r.reversed_at && !r.payout_id && (
            <form action={estornarRecebimento.bind(null, slug, key, r.id)}>
              <ConfirmSubmitButton title="Estornar" className={SMALL}
                confirmMessage={`Estornar "${r.description}" (${fmt(Number(r.gross_amount))})? Use quando o dinheiro foi devolvido ou o registro está errado. Sai do saldo e do caixa, e não dá para desfazer.`}>
                Estornar
              </ConfirmSubmitButton>
            </form>
          )} />
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-gray-900">Como {name} recebe</h2>
        {rule?.receiver === 'own' && !rule.pix_key && !platformReady && (
          <p className="text-sm rounded-lg px-3 py-2 border text-amber-800 bg-amber-50 border-amber-200">
            Falta a conta: cadastre a chave Pix ou uma plataforma abaixo. Até lá, os eventos mostram a chave digitada no formulário de cada um.
          </p>
        )}
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <RegraForm slug={slug} unit={key} rule={rule} baseRule={findRule(rules, null)} />
        </div>
      </section>

      <details open={rule?.receiver === 'own' && !!rule.provider} className="group">
        <summary className="cursor-pointer text-base font-semibold text-gray-900 py-1">
          Plataforma própria (opcional){platformReady && <span className="ml-2 text-sm font-normal text-green-700">{getPaymentProvider(rule?.provider)?.name} ligada</span>}
        </summary>
        <p className="text-sm text-gray-500 mb-3">
          Se {name} tem conta própria numa plataforma, os eventos que ela recebe direto confirmam o pagamento sozinhos. Sem isso, usam a chave Pix com comprovante.
        </p>
        <PlataformaForm slug={slug} unit={key} owner={name} {...platformFormProps(rule)} />
      </details>
    </main>
  )
}
