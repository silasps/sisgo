'use server'

import { getEditableSchoolApplication } from '@/lib/inscricoes/editableApplication'
import { checkSubmissionCapacity } from '@/lib/students/classCapacity'
import {
  eventLodgingCategory, eventMembers, priceForFormData, readEventData,
  type EventFormData, type EventMember, type EventRelation,
} from '@/lib/school/eventForm'
import { findEventDuplicates, loadEventFormContext, type DuplicateCheckPerson } from '@/lib/school/eventFormServer'
import { submitEventApplication } from '@/lib/school/eventSubmit'
import { automaticPaymentReady, confirmEventPayment, getOrCreateEventCharge, type SchoolPaymentRow } from '@/lib/school/eventPayments'
import { createAdminClient } from '@/lib/supabase/admin'

// Seções do form_data que o formulário de evento grava (mesmas chaves do
// formulário de escola onde o dado é o mesmo — ver lib/school/eventForm.ts).
const ALLOWED_KEYS = ['s1', 's4', 's5', 's8', 's12', 'ev'] as const
type Patch = Partial<Record<(typeof ALLOWED_KEYS)[number], Record<string, unknown>>>

const RELATIONS: EventRelation[] = ['conjuge', 'filho', 'dependente']

function str(value: unknown, max = 500): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

// Só o que o formulário manda de cada familiar — nada de campo solto no jsonb.
function sanitizeMembers(raw: unknown): EventMember[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 20).map((m, i) => {
    const r = (m ?? {}) as Record<string, unknown>
    const parentesco = RELATIONS.includes(r.parentesco as EventRelation) ? r.parentesco as EventRelation : 'dependente'
    return {
      key: str(r.key, 64) || `m${i}`,
      nome: str(r.nome, 200),
      parentesco,
      data_nascimento: str(r.data_nascimento, 10),
      sexo: r.sexo === 'M' || r.sexo === 'F' ? r.sexo : '',
      cpf: str(r.cpf, 20),
      email: str(r.email, 200).toLowerCase(),
      celular: str(r.celular, 40),
      alergias: str(r.alergias),
      restricao_alimentar: str(r.restricao_alimentar),
      medicamento: str(r.medicamento),
      condicao: str(r.condicao),
    }
  })
}

// Mescla os dados de uma etapa (seção a seção, campo a campo) e recalcula o
// que é derivado: total de pessoas e a acomodação (pelo sexo do responsável
// e por quem vem junto — ver eventLodgingCategory).
export async function salvarEtapaEvento(slug: string, token: string, patch: Patch, nextStep: number) {
  const result = await getEditableSchoolApplication(token, slug)
  if ('error' in result) return { error: result.error }
  const { app, sb } = result

  const existing = (app.form_data as Record<string, unknown>) ?? {}
  const updated: Record<string, unknown> = { ...existing }
  for (const key of ALLOWED_KEYS) {
    const value = patch[key]
    if (key === 'ev' || !value || typeof value !== 'object') continue
    const clean = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, str(v, 2000)]))
    updated[key] = { ...((existing[key] as Record<string, unknown>) ?? {}), ...clean }
  }

  // `ev` campo a campo: o cliente não grava membro/valor/pessoas (derivados).
  const ev = { ...((existing.ev as EventFormData | undefined) ?? {}), v: 1 } as EventFormData
  const evPatch = (patch.ev ?? {}) as Record<string, unknown>
  if (evPatch.modo === 'individual' || evPatch.modo === 'familia') ev.modo = evPatch.modo
  if (evPatch.hospedagem === 'com' || evPatch.hospedagem === 'sem') ev.hospedagem = evPatch.hospedagem
  for (const k of ['aceite_termos', 'aceite_menores', 'aceite_orientacoes'] as const) {
    if (k in evPatch) { if (evPatch[k] === 'sim') ev[k] = 'sim'; else delete ev[k] }
  }
  if (typeof evPatch.lang === 'string') ev.lang = evPatch.lang.slice(0, 5)
  if ('familia' in evPatch) ev.familia = sanitizeMembers(evPatch.familia)
  const members = eventMembers(ev)
  ev.pessoas = 1 + members.length
  updated.ev = ev

  const s4 = { ...((updated.s4 as Record<string, string> | undefined) ?? {}) }
  const sexo = (updated.s5 as Record<string, string> | undefined)?.sexo
  const categoria = ev.hospedagem === 'com' ? eventLodgingCategory(sexo, members) : null
  if (categoria) s4.categoria_hospedagem = categoria
  else delete s4.categoria_hospedagem
  updated.s4 = s4

  // Estado civil/cônjuge nas chaves antigas — a tela da inscrição, os
  // relatórios e a hospedagem leem daí.
  const conjuge = members.find(m => m.parentesco === 'conjuge')
  const s5 = { ...((updated.s5 as Record<string, string> | undefined) ?? {}) }
  if (conjuge) { s5.estado_civil = 'casado'; s5.conjuge_nome = conjuge.nome }
  updated.s5 = s5

  const { error } = await sb.from('school_applications').update({
    form_data: updated,
    current_section: Math.max(1, Math.min(20, Math.round(nextStep))),
  }).eq('id', app.id)
  if (error) return { error: 'Não foi possível salvar. Tente de novo.' }
  return { success: true }
}

// Etapas "Seus dados" e "Quem vem com você": alguém da lista já está
// inscrito na turma? Mostra quem e por qual inscrição, antes de seguir.
export async function conferirDuplicidadeEvento(slug: string, token: string, people: DuplicateCheckPerson[]) {
  const result = await getEditableSchoolApplication(token, slug)
  if ('error' in result) return { error: result.error, conflicts: [] }
  const { app, sb } = result
  if (!app.class_id) return { conflicts: [] }
  const conflicts = await findEventDuplicates(sb, {
    classId: app.class_id,
    excludeApplicationId: app.id,
    people: people.slice(0, 21).map(p => ({ nome: str(p.nome, 200), cpf: str(p.cpf, 20), email: str(p.email, 200), data_nascimento: str(p.data_nascimento, 10) })),
  })
  return { conflicts }
}

// Antes da tela de pagamento: ninguém paga por uma vaga que já acabou.
export async function conferirVagasEvento(slug: string, token: string) {
  const result = await getEditableSchoolApplication(token, slug)
  if ('error' in result) return { error: result.error }
  const capacityError = await checkSubmissionCapacity(result.sb, result.app)
  if (capacityError) return { error: capacityError }
  return { success: true }
}

// Envio da inscrição (lógica em lib/school/eventSubmit.ts). Com Pix
// automático, quem conclui é a confirmação do pagamento (consultarPagamentoPix
// ou o webhook), não este botão.
export async function enviarInscricaoEvento(slug: string, token: string) {
  const result = await getEditableSchoolApplication(token, slug)
  if ('error' in result) return { error: result.error }
  return submitEventApplication(result.sb, result.app, slug)
}

// ── Pix automático (gateway) ──────────────────────────────────────────────

/** Gera (ou reaproveita) a cobrança Pix do total. Confere vagas antes: ninguém paga por vaga esgotada. */
export async function iniciarPagamentoPix(slug: string, token: string): Promise<{ error: string } | { amount: number; copyPaste: string | null; qrBase64: string | null }> {
  const result = await getEditableSchoolApplication(token, slug)
  if ('error' in result) return { error: result.error ?? 'Formulário não encontrado.' }
  const { app, sb } = result
  const ctx = await loadEventFormContext(sb, app.school_id, app.class_id)
  if (!ctx?.config) return { error: 'Formulário não encontrado.' }
  const formData = (app.form_data as Record<string, unknown>) ?? {}
  const s1 = (formData.s1 as Record<string, string> | undefined) ?? {}
  if (readEventData(formData)?.aceite_termos !== 'sim') return { error: 'Confirme os termos do evento antes de pagar.' }
  const capacityError = await checkSubmissionCapacity(sb, app)
  if (capacityError) return { error: capacityError }
  if (!(await automaticPaymentReady(sb, app.organization_id, ctx.config))) return { error: 'O pagamento automático não está disponível. Fale com a organização do evento.' }
  const price = priceForFormData(ctx.config, ctx.pricing, formData)
  if (price.total <= 0) return { error: 'Esta inscrição não tem valor a pagar.' }
  try {
    const charge = await getOrCreateEventCharge(sb, {
      organizationId: app.organization_id,
      applicationId: app.id,
      amount: price.total,
      description: `${ctx.school.name}${ctx.turma?.name ? ` — ${ctx.turma.name}` : ''}: inscrição de ${s1.nome ?? ''}${price.lines.length > 1 ? ` (+${price.lines.length - 1})` : ''}`,
    })
    return { amount: Number(charge.amount), copyPaste: charge.pix_copy_paste, qrBase64: charge.pix_qr_base64 }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Não foi possível gerar o Pix.' }
  }
}

/** A tela do Pix pergunta de tempos em tempos; pago → conclui o envio (o webhook faz o mesmo). */
export async function consultarPagamentoPix(slug: string, token: string): Promise<{ error: string } | { status: 'pending' } | { status: 'enviado'; names: string[] }> {
  const sb = createAdminClient()
  const { data: app } = await sb.from('school_applications')
    .select('id, organization_id, school_id, status, form_data, class_id, organizations(slug)')
    .eq('token', token).maybeSingle()
  if (!app || (app.organizations as unknown as { slug: string } | null)?.slug !== slug) return { error: 'Formulário não encontrado.' }
  const names = () => {
    const fd = (app.form_data as Record<string, unknown>) ?? {}
    return [((fd.s1 as Record<string, string> | undefined)?.nome ?? '').trim(), ...eventMembers(readEventData(fd)).map(m => m.nome)].filter(Boolean)
  }
  if (app.status !== 'rascunho') return { status: 'enviado', names: names() }
  const { data: rows } = await sb.from('school_application_payments')
    .select('*').eq('application_id', app.id).in('status', ['pending', 'paid'])
    .order('created_at', { ascending: false }).limit(3)
  for (const row of (rows ?? []) as SchoolPaymentRow[]) {
    if (await confirmEventPayment(sb, row)) {
      const paid = { ...row, status: 'paid' as const, paid_at: row.paid_at ?? new Date().toISOString() }
      const sent = await submitEventApplication(sb, app, slug, paid)
      if ('error' in sent) return { error: sent.error }
      return { status: 'enviado', names: sent.names }
    }
  }
  return { status: 'pending' }
}
