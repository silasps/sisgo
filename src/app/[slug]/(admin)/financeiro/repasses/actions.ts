'use server'

import { redirect } from 'next/navigation'
import { parseUnitKey, todayInBrazil, unitKey, unitName, type UnitRef } from '@/lib/finance/receiving'
import { requirePaymentManager } from '../../configuracoes/pagamentos-inscricoes/auth'

const PROOF_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }

const screen = (slug: string, unit: UnitRef | null) => `/${slug}/financeiro/repasses${unit ? `/${unitKey(unit)}` : ''}`
const done = (path: string, message: string): never => redirect(`${path}?flash_success=${encodeURIComponent(message)}`)
const fail = (path: string, message: string): never => redirect(`${path}?flash_error=${encodeURIComponent(message)}`)

/** `key` nulo = a própria base. Null = sem acesso ou unidade de outra base. */
async function authorize(slug: string, key: string | null) {
  const ctx = await requirePaymentManager(slug)
  if (!ctx) return null
  if (key === null) return { ...ctx, unit: null, name: 'a base' }
  const unit = parseUnitKey(key)
  const name = unit && await unitName(ctx.db, ctx.orgId, unit)
  return unit && name ? { ...ctx, unit, name } : null
}

/** "10,5" → 10.5; vazio → null; inválido → undefined. */
function decimal(value: FormDataEntryValue | null): number | null | undefined {
  const raw = String(value ?? '').trim().replace('%', '').replace(',', '.')
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined
}

/** Regra da base (taxa padrão e chave Pix) ou da unidade (quem recebe, taxa própria e chave). */
export async function salvarRegra(slug: string, key: string | null, fd: FormData) {
  const ctx = await authorize(slug, key)
  if (!ctx) return fail(`/${slug}/dashboard`, 'Você não tem acesso a esta configuração.')
  const back = screen(slug, ctx.unit)
  const percent = decimal(fd.get('fee_percent'))
  const fixed = decimal(fd.get('fee_fixed'))
  if (percent === undefined || (percent ?? 0) > 100) return fail(back, 'A taxa em porcentagem vai de 0 a 100.')
  if (fixed === undefined || (fixed ?? 0) > 99_999_999) return fail(back, 'Confira o valor fixo da taxa.')
  const text = (k: string, max: number) => String(fd.get(k) ?? '').trim().slice(0, max) || null
  const { error } = await ctx.db.from('receiving_rules').upsert({
    organization_id: ctx.orgId,
    school_id: ctx.unit?.schoolId ?? null,
    ministry_id: ctx.unit?.ministryId ?? null,
    receiver: ctx.unit && fd.get('receiver') === 'own' ? 'own' : 'base',
    fee_percent: percent,
    fee_fixed: fixed,
    pix_key: text('pix_key', 140),
    pix_key_type: text('pix_key_type', 20),
    pix_beneficiary: text('pix_beneficiary', 140),
    updated_by: ctx.userId,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'organization_id,school_id,ministry_id' })
  if (error) {
    console.error('[repasses] regra', error.message)
    return fail(back, 'Não foi possível salvar. Tente de novo.')
  }
  return done(back, 'Salvo. Vale para os próximos pagamentos.')
}

export type PayoutState = { error: string } | null

/** Registra a transferência que a secretaria já fez no banco. O SISGO não move dinheiro. */
export async function registrarRepasse(slug: string, key: string, _prev: PayoutState, fd: FormData): Promise<PayoutState> {
  const ctx = await authorize(slug, key)
  if (!ctx?.unit) return { error: 'Você não tem acesso aos repasses.' }
  const receipts = fd.getAll('receipts').map(String)
  const expected = Number(fd.get('expected'))
  if (!receipts.length || !(expected > 0)) return { error: 'Marque pelo menos um recebimento.' }
  const paidOn = String(fd.get('paid_on') ?? '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || paidOn > todayInBrazil()) return { error: 'Informe o dia em que a transferência foi feita (hoje ou antes).' }

  const file = fd.get('proof')
  let proof: string | null = null
  if (file instanceof File && file.size > 0) {
    const ext = PROOF_TYPES[file.type]
    if (!ext) return { error: 'O comprovante precisa ser uma imagem (JPG, PNG ou WebP) ou PDF.' }
    if (file.size > 10 * 1024 * 1024) return { error: 'O comprovante deve ter no máximo 10 MB.' }
    proof = `${ctx.orgId}/repasses/${crypto.randomUUID()}.${ext}`
    const { error } = await ctx.db.storage.from('payment-receipts').upload(proof, Buffer.from(await file.arrayBuffer()), { contentType: file.type })
    if (error) return { error: 'Não foi possível enviar o comprovante. Tente de novo.' }
  }
  const { error } = await ctx.db.rpc('register_unit_payout', {
    p_org: ctx.orgId, p_school: ctx.unit.schoolId, p_ministry: ctx.unit.ministryId,
    p_receipts: receipts, p_expected: expected, p_paid_on: paidOn,
    p_method: String(fd.get('method') ?? '').trim().slice(0, 60) || null,
    p_notes: String(fd.get('notes') ?? '').trim().slice(0, 500) || null,
    p_proof: proof, p_unit_name: ctx.name, p_user: ctx.userId,
  })
  if (error) {
    if (proof) await ctx.db.storage.from('payment-receipts').remove([proof])
    if (error.message.includes('payout_changed')) return { error: 'A lista mudou enquanto você estava aqui (outro repasse ou estorno). Recarregue a página e confira antes de registrar.' }
    console.error('[repasses]', error.message)
    return { error: 'Não foi possível registrar o repasse. Tente de novo.' }
  }
  return done(screen(slug, ctx.unit), 'Repasse registrado.')
}

/** Repasse registrado por engano: os recebimentos voltam para a lista. */
export async function desfazerRepasse(slug: string, key: string, payoutId: string) {
  const ctx = await authorize(slug, key)
  if (!ctx?.unit) return fail(`/${slug}/dashboard`, 'Você não tem acesso aos repasses.')
  const back = screen(slug, ctx.unit)
  const { data: payout } = await ctx.db.from('unit_payouts').select('proof_path').eq('id', payoutId).eq('organization_id', ctx.orgId).maybeSingle()
  const { error } = await ctx.db.rpc('undo_unit_payout', { p_org: ctx.orgId, p_payout: payoutId })
  if (error) return fail(back, 'Não foi possível desfazer. Recarregue a página e confira se ele já não foi desfeito.')
  if (payout?.proof_path) await ctx.db.storage.from('payment-receipts').remove([payout.proof_path])
  return done(back, 'Repasse desfeito. Os recebimentos voltaram para "A repassar".')
}

/** Dinheiro devolvido ou registro errado: sai do saldo e do caixa. */
export async function estornarRecebimento(slug: string, key: string, receiptId: string) {
  const ctx = await authorize(slug, key)
  if (!ctx?.unit) return fail(`/${slug}/dashboard`, 'Você não tem acesso aos repasses.')
  const back = screen(slug, ctx.unit)
  const { error } = await ctx.db.rpc('reverse_unit_receipt', { p_org: ctx.orgId, p_receipt: receiptId, p_user: ctx.userId })
  if (error) return fail(back, 'Não foi possível estornar. Se já foi repassado, desfaça o repasse antes.')
  return done(back, 'Recebimento estornado.')
}
