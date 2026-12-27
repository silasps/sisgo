import type { createAdminClient } from '@/lib/supabase/admin'
import type { PaymentProviderId, ProviderCredentials } from '@/lib/payments/providers'
import type { PixInfo } from '@/lib/school/formConfig'

type AdminClient = ReturnType<typeof createAdminClient>

// Quem recebe o dinheiro de cada escola/ministério (migration 208).
//  * Padrão por unidade em receiving_rules; exceção no evento
//    (schools.receive_override) ou na cobrança (finance_charges.receive_override).
//  * 'base': entra na conta da base, que fica com a taxa e repassa o resto
//    quando a secretaria decidir (Financeiro → Recebimentos e repasses).
//  * 'own': entra direto na conta da unidade (plataforma ou chave Pix dela);
//    a base não fica com nada nem deve nada.
// Quem muda isso é quem cuida do recebimento (lib/auth/payment-access.ts).

export type Receiver = 'base' | 'own'
export type UnitRef = { schoolId: string | null; ministryId: string | null }

export type ReceivingRule = {
  id: string
  organization_id: string
  school_id: string | null
  ministry_id: string | null
  receiver: Receiver
  fee_percent: number | null
  fee_fixed: number | null
  pix_key: string | null
  pix_key_type: string | null
  pix_beneficiary: string | null
  provider: string | null
  credentials: Partial<Record<PaymentProviderId, ProviderCredentials>>
  webhook_token: string | null
  enabled: boolean
}

export type Receiving = {
  /** Null = da própria base (evento sem ministério nem escola). */
  unit: UnitRef | null
  receiver: Receiver
  rule: ReceivingRule | null
  baseRule: ReceivingRule | null
  feePercent: number
  feeFixed: number
  /** Chave Pix de quem recebe; null = não cadastrada (o evento usa a do formulário dele). */
  pix: PixInfo | null
}

export const asReceiver = (v: unknown): Receiver | null => (v === 'base' || v === 'own' ? v : null)

const isUuid = (v: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)

/** "escola-<id>" / "ministerio-<id>": usado no endereço e nos selects. */
export function unitKey(u: UnitRef): string {
  return u.schoolId ? `escola-${u.schoolId}` : `ministerio-${u.ministryId}`
}

export function parseUnitKey(value: unknown): UnitRef | null {
  const [, kind, id] = /^(escola|ministerio)-(.+)$/.exec(String(value ?? '')) ?? []
  if (!id || !isUuid(id)) return null
  return kind === 'escola' ? { schoolId: id, ministryId: null } : { schoolId: null, ministryId: id }
}

/** Dono do dinheiro do evento: o ministério que organiza; senão, a escola ligada; senão, a base. */
export function eventUnit(row: { event_ministry_id?: string | null; event_school_id?: string | null }): UnitRef | null {
  if (row.event_ministry_id) return { schoolId: null, ministryId: row.event_ministry_id }
  if (row.event_school_id) return { schoolId: row.event_school_id, ministryId: null }
  return null
}

/** Nome da unidade, se ela é mesmo desta base (evento não é unidade). */
export async function unitName(db: AdminClient, orgId: string, unit: UnitRef): Promise<string | null> {
  if (unit.schoolId) {
    const { data } = await db.from('schools').select('name, school_type').eq('id', unit.schoolId).eq('organization_id', orgId).maybeSingle()
    return data && data.school_type !== 'evento' ? (data.name as string) : null
  }
  const { data } = await db.from('ministries').select('name').eq('id', unit.ministryId ?? '').eq('organization_id', orgId).maybeSingle()
  return (data?.name as string | undefined) ?? null
}

/** Todas as regras da base. Lança erro se não conseguir ler: na dúvida, ninguém recebe na conta errada. */
export async function loadReceivingRules(db: AdminClient, orgId: string): Promise<ReceivingRule[]> {
  const { data, error } = await db.from('receiving_rules').select('*').eq('organization_id', orgId)
  if (error) throw new Error('Não foi possível ler quem recebe os pagamentos.')
  return ((data ?? []) as ReceivingRule[]).map(r => ({ ...r, credentials: r.credentials ?? {} }))
}

export function findRule(rules: ReceivingRule[], unit: UnitRef | null): ReceivingRule | null {
  return rules.find(r => r.school_id === (unit?.schoolId ?? null) && r.ministry_id === (unit?.ministryId ?? null)) ?? null
}

function rulePix(r: ReceivingRule | null): PixInfo | null {
  return r?.pix_key ? { key: r.pix_key, key_type: r.pix_key_type ?? '', beneficiary: r.pix_beneficiary ?? '' } : null
}

export function resolveReceiving(rules: ReceivingRule[], unit: UnitRef | null, override: Receiver | null): Receiving {
  const baseRule = findRule(rules, null)
  const rule = unit ? findRule(rules, unit) : null
  const receiver: Receiver = unit ? override ?? rule?.receiver ?? 'base' : 'base'
  return {
    unit, receiver, rule, baseRule,
    feePercent: Number(rule?.fee_percent ?? baseRule?.fee_percent ?? 0),
    feeFixed: Number(rule?.fee_fixed ?? baseRule?.fee_fixed ?? 0),
    pix: rulePix(receiver === 'own' ? rule : baseRule),
  }
}

/** Quem recebe as inscrições deste evento (`schoolId` = registro do evento em schools). */
export async function eventReceiving(db: AdminClient, orgId: string, schoolId: string): Promise<Receiving> {
  const [{ data: row, error }, rules] = await Promise.all([
    db.from('schools').select('event_ministry_id, event_school_id, receive_override').eq('id', schoolId).eq('organization_id', orgId).maybeSingle(),
    loadReceivingRules(db, orgId),
  ])
  if (error || !row) throw new Error('Não foi possível ler quem recebe os pagamentos.')
  return resolveReceiving(rules, eventUnit(row), asReceiver(row.receive_override))
}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** "10% + R$ 2,00" ou "sem taxa". */
export function feeLabel(percent: number, fixed: number): string {
  const parts = [percent > 0 ? `${percent.toLocaleString('pt-BR')}%` : '', fixed > 0 ? brl(fixed) : ''].filter(Boolean)
  return parts.length ? parts.join(' + ') : 'sem taxa'
}

/** Data de hoje no Brasil: à noite, o dia em UTC já é o seguinte. */
export function todayInBrazil(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

/** Registra o recebimento e o lançamento no caixa de quem recebeu. Repetir a mesma origem não faz nada. */
export async function registerReceipt(db: AdminClient, p: {
  orgId: string
  source: 'inscricao' | 'cobranca'
  sourceId: string
  receiving: Receiving
  description: string
  amount: number
  method: string
  userId: string | null
}): Promise<void> {
  const { error } = await db.rpc('register_unit_receipt', {
    p_org: p.orgId, p_source: p.source, p_source_id: p.sourceId,
    p_school: p.receiving.unit?.schoolId ?? null, p_ministry: p.receiving.unit?.ministryId ?? null,
    p_description: p.description.slice(0, 300), p_receiver: p.receiving.receiver, p_gross: p.amount,
    p_fee_percent: p.receiving.feePercent, p_fee_fixed: p.receiving.feeFixed,
    p_method: p.method, p_received_on: todayInBrazil(), p_user: p.userId,
  })
  if (error) {
    console.error('[recebimento]', p.source, p.sourceId, error.message)
    throw new Error('Não foi possível registrar o recebimento.')
  }
}

type FormData = { s1?: { nome?: string }; payment_receipt?: { path?: string }; ev?: { valor?: { total?: number }; pagamento?: unknown } }

/**
 * Inscrições de evento aceitas com comprovante de Pix manual: aceitar = o
 * dinheiro foi conferido. Se a base recebe mas ainda não cadastrou a chave dela
 * (Recebimentos e repasses), o formulário usou uma chave digitada pelo
 * organizador e não dá para saber de quem é: não registra, para não inventar
 * uma dívida. O pago pela plataforma já foi registrado na confirmação.
 */
export async function registerManualEventReceipts(db: AdminClient, p: {
  orgId: string; schoolId: string; eventName: string; applicationIds: string[]; userId: string | null
}): Promise<void> {
  const { data } = await db.from('school_applications').select('id, form_data').in('id', p.applicationIds).eq('organization_id', p.orgId)
  const paid = ((data ?? []) as { id: string; form_data: FormData | null }[]).filter(({ form_data: f }) =>
    Number(f?.ev?.valor?.total ?? 0) > 0 && !f?.ev?.pagamento && f?.payment_receipt?.path)
  if (!paid.length) return
  const receiving = await eventReceiving(db, p.orgId, p.schoolId)
  if (receiving.receiver === 'base' && !receiving.pix) return
  await Promise.all(paid.map(a => registerReceipt(db, {
    orgId: p.orgId, source: 'inscricao', sourceId: a.id, receiving,
    description: `${p.eventName}: inscrição de ${a.form_data?.s1?.nome?.trim() || 'participante'}`,
    amount: Number(a.form_data!.ev!.valor!.total), method: 'Pix com comprovante', userId: p.userId,
  })))
}

export type ReceivableUnit = UnitRef & { key: string; name: string; kind: 'escola' | 'ministerio' }

/** Escolas (sem os eventos) e ministérios ativos da base. */
export async function listUnits(db: AdminClient, orgId: string): Promise<ReceivableUnit[]> {
  const [{ data: schools }, { data: ministries }] = await Promise.all([
    db.from('schools').select('id, name, school_type').eq('organization_id', orgId).eq('active', true).order('name'),
    db.from('ministries').select('id, name').eq('organization_id', orgId).eq('active', true).order('name'),
  ])
  const unit = (ref: UnitRef, name: string, kind: ReceivableUnit['kind']) => ({ ...ref, key: unitKey(ref), name, kind })
  return [
    ...(schools ?? []).filter(s => s.school_type !== 'evento').map(s => unit({ schoolId: s.id, ministryId: null }, s.name, 'escola')),
    ...(ministries ?? []).map(m => unit({ schoolId: null, ministryId: m.id }, m.name, 'ministerio')),
  ]
}
