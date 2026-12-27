import type { createAdminClient } from '@/lib/supabase/admin'
import type { UnitRef } from '@/lib/finance/receiving'

type AdminClient = ReturnType<typeof createAdminClient>

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('pt-BR')

export type UnitReceipt = {
  id: string; source: string; source_id: string; description: string; receiver: 'base' | 'own'
  gross_amount: number; fee_amount: number; net_amount: number
  method: string | null; received_on: string; payout_id: string | null; reversed_at: string | null
}
export type UnitPayout = { id: string; amount: number; paid_on: string; method: string | null; notes: string | null; proof_path: string | null; proofUrl: string | null }

const LIST = 100

/** Recebimentos e repasses de uma unidade. Quem chama confere o acesso. */
export async function loadUnitStatement(db: AdminClient, orgId: string, unit: UnitRef) {
  const [column, id] = unit.schoolId ? ['school_id', unit.schoolId] : ['ministry_id', unit.ministryId ?? '']
  const receipts = () => db.from('unit_receipts').select('*').eq('organization_id', orgId).eq(column, id)
  const [open, recent, paid] = await Promise.all([
    receipts().eq('receiver', 'base').is('payout_id', null).is('reversed_at', null).gt('net_amount', 0).order('received_on').order('created_at').limit(1000),
    receipts().order('received_on', { ascending: false }).order('created_at', { ascending: false }).limit(LIST),
    db.from('unit_payouts').select('id, amount, paid_on, method, notes, proof_path').eq('organization_id', orgId).eq(column, id)
      .order('paid_on', { ascending: false }).order('created_at', { ascending: false }).limit(LIST),
  ])
  if (open.error || recent.error || paid.error) throw new Error('Não foi possível ler os recebimentos.')
  const paths = (paid.data ?? []).map(p => p.proof_path as string | null).filter((p): p is string => !!p)
  const signed = paths.length ? (await db.storage.from('payment-receipts').createSignedUrls(paths, 3600)).data ?? [] : []
  const urls = new Map(signed.map(s => [s.path, s.signedUrl]))
  return {
    open: (open.data ?? []) as UnitReceipt[],
    recent: (recent.data ?? []) as UnitReceipt[],
    payouts: (paid.data ?? []).map(p => ({ ...p, proofUrl: (p.proof_path && urls.get(p.proof_path)) || null })) as UnitPayout[],
  }
}

type Statement = Awaited<ReturnType<typeof loadUnitStatement>>

/** Extrato: o que entrou, o que a base ainda deve e o que já repassou. */
export function UnitReceiptList({ receipts, payouts, actions }: {
  receipts: UnitReceipt[]
  payouts: UnitPayout[]
  /** Botão por linha (ex.: estornar), só para quem cuida do recebimento. */
  actions?: (r: UnitReceipt) => React.ReactNode
}) {
  const paidOn = new Map(payouts.map(p => [p.id, p.paid_on]))
  const status = (r: UnitReceipt) =>
    r.reversed_at ? 'Estornado'
      : r.receiver === 'own' ? 'Recebido direto'
        : r.payout_id ? `Repassado${paidOn.has(r.payout_id) ? ` em ${day(paidOn.get(r.payout_id)!)}` : ''}`
          : r.net_amount > 0 ? 'Na base, a repassar' : 'Ficou com a base (taxa)'
  return (
    <ul className="divide-y divide-gray-100">
      {receipts.map(r => (
        <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className={`text-sm font-medium ${r.reversed_at ? 'text-gray-500 line-through' : 'text-gray-900'}`}>{r.description}</p>
            <p className="text-xs text-gray-500 mt-0.5">
              {day(r.received_on)}{r.method ? ` · ${r.method}` : ''} · {status(r)}
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-sm font-semibold text-gray-900">{fmt(Number(r.net_amount))}</p>
            {Number(r.fee_amount) > 0 && <p className="text-xs text-gray-500">de {fmt(Number(r.gross_amount))}, taxa {fmt(Number(r.fee_amount))}</p>}
            {actions?.(r)}
          </div>
        </li>
      ))}
    </ul>
  )
}

export function UnitPayoutList({ payouts, actions }: { payouts: UnitPayout[]; actions?: (p: UnitPayout) => React.ReactNode }) {
  return (
    <ul className="divide-y divide-gray-100">
      {payouts.map(p => (
        <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-900">{day(p.paid_on)}{p.method ? ` · ${p.method}` : ''}</p>
            {p.notes && <p className="text-xs text-gray-500 mt-0.5">{p.notes}</p>}
            {p.proofUrl && <a href={p.proofUrl} target="_blank" rel="noreferrer" className="inline-block py-1 text-xs font-semibold text-brand-700 underline">Ver comprovante</a>}
          </div>
          <div className="text-right shrink-0">
            <p className="text-sm font-semibold text-gray-900">{fmt(Number(p.amount))}</p>
            {actions?.(p)}
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Para quem lidera a unidade (Caixa da área): só leitura. */
export function UnitStatement({ statement }: { statement: Statement }) {
  const { open, recent, payouts } = statement
  const owed = open.reduce((s, r) => s + Number(r.net_amount), 0)
  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-gray-200 bg-white p-5">
        <p className="text-xl font-bold text-gray-900">{fmt(owed)}</p>
        <p className="mt-1 text-xs text-gray-500">
          {owed > 0 ? 'A base recebeu por vocês e ainda vai repassar. A secretaria define a data.' : 'A base não tem nada a repassar para vocês agora.'}
        </p>
      </div>
      <div className="grid gap-4 xl:grid-cols-2 items-start">
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-800">Inscrições e cobranças recebidas</h2>
          {recent.length ? <UnitReceiptList receipts={recent} payouts={payouts} />
            : <p className="p-6 text-center text-sm text-gray-500">Nenhum pagamento ainda. Aparecem aqui as inscrições de evento e as cobranças pagas desta área.</p>}
        </div>
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-800">Repasses da base</h2>
          {payouts.length ? <UnitPayoutList payouts={payouts} />
            : <p className="p-6 text-center text-sm text-gray-500">Nenhum repasse ainda. Quando a secretaria repassar, o comprovante aparece aqui.</p>}
        </div>
      </div>
    </section>
  )
}
