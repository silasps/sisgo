'use server'

import { getEditableSchoolApplication } from '@/lib/inscricoes/editableApplication'
import {
  applyEventDerived, eventDays, eventMembers, priceForFormData, readEventData, TITULAR,
  type EventChoice, type EventFormConfig, type EventFormData, type EventMember, type EventRelation,
} from '@/lib/school/eventForm'
import { eventCapacityIssue, findEventDuplicates, isLinkableApplication, linkCandidateFrom, loadEventFormContext, type DuplicateCheckPerson } from '@/lib/school/eventFormServer'
import { submitEventApplication } from '@/lib/school/eventSubmit'
import { automaticPaymentReady, confirmEventPayment, getOrCreateEventCharge, type SchoolPaymentRow } from '@/lib/school/eventPayments'
import { getPaymentProvider } from '@/lib/payments/providers'
import { createAdminClient } from '@/lib/supabase/admin'
import { rememberDraft } from '@/lib/school/draftCookie'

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
      ...(r.vinculo && typeof r.vinculo === 'object' && str((r.vinculo as Record<string, unknown>).application_id, 60)
        ? { vinculo: {
            application_id: str((r.vinculo as Record<string, unknown>).application_id, 60), hospedagem: false,
            // Só a escolha de onde se hospeda vem do cliente; o resto sai da inscrição (resolveLinks).
            ...(typeof (r.vinculo as Record<string, unknown>).junto === 'boolean' ? { junto: (r.vinculo as Record<string, unknown>).junto as boolean } : {}),
          } }
        : {}),
    }
  })
}

// Vínculo com inscrição própria: o cliente só diz QUAL inscrição; aqui
// confere (mesma turma, sozinha, mesmo CPF e nascimento) e copia dela nome,
// sexo, nascimento, hospedagem e pacote. Não confere → vira familiar comum
// (e o envio acusa o duplicado).
async function resolveLinks(
  sb: Parameters<typeof findEventDuplicates>[0],
  app: { id: string; class_id: string | null },
  members: EventMember[],
  config: EventFormConfig | null,
): Promise<EventMember[]> {
  const ids = members.map(m => m.vinculo?.application_id).filter((id): id is string => !!id)
  if (!ids.length) return members
  const { data } = await sb.from('school_applications')
    .select('id, class_id, status, group_id, form_data, school_interest_forms(status)').in('id', ids)
  const rows = new Map(((data ?? []) as unknown as {
    id: string; class_id: string | null; status: string; group_id: string | null
    form_data: Record<string, unknown> | null; school_interest_forms: { status: string } | null
  }[]).map(r => [r.id, r]))
  return members.map(m => {
    if (!m.vinculo) return m
    const row = rows.get(m.vinculo.application_id)
    const s5 = (row?.form_data?.s5 as Record<string, string> | undefined) ?? {}
    const ok = !!row && row.id !== app.id && row.class_id === app.class_id && ['enviado', 'em_analise', 'aprovado'].includes(row.status)
      && !['descartado', 'excluido'].includes(row.school_interest_forms?.status ?? '')
      && isLinkableApplication(row)
      && (s5.cpf ?? '').replace(/\D/g, '') === (m.cpf ?? '').replace(/\D/g, '') && !!m.cpf
      && (s5.data_nascimento ?? '').slice(0, 10) === m.data_nascimento
    if (!ok) { const rest = { ...m }; delete rest.vinculo; return rest }
    const c = linkCandidateFrom(row, config)
    // "Fica com a família?" só vale pra filho/dependente com hospedagem própria.
    const junto = c.hospedagem && m.parentesco !== 'conjuge' && typeof m.vinculo.junto === 'boolean' ? { junto: m.vinculo.junto } : {}
    return {
      ...m, nome: c.nome || m.nome, sexo: c.sexo || m.sexo, data_nascimento: c.data_nascimento || m.data_nascimento,
      vinculo: { application_id: c.application_id, hospedagem: c.hospedagem, pacote_id: c.pacote_id, ...junto },
    }
  })
}

// Escolhas de pacote: só pacotes/adicionais que existem e dias do evento.
function sanitizeChoices(raw: unknown, config: EventFormConfig, days: string[]): Record<string, EventChoice> {
  if (!raw || typeof raw !== 'object') return {}
  const out: Record<string, EventChoice> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>).slice(0, 21)) {
    const v = (value ?? {}) as Record<string, unknown>
    const pkg = config.packages.find(p => p.id === v.pacote)
    if (!pkg) continue
    const cleanKey = key === TITULAR ? TITULAR : str(key, 64)
    if (!cleanKey) continue
    const choice: EventChoice = { pacote: pkg.id }
    if (pkg.unit === 'dia' && Array.isArray(v.dias)) choice.dias = [...new Set(v.dias.filter((d): d is string => typeof d === 'string' && days.includes(d)))].sort()
    if (Array.isArray(v.adicionais)) choice.adicionais = [...new Set(v.adicionais.filter((a): a is string => typeof a === 'string' && config.adicionais.some(x => x.id === a)))]
    out[cleanKey] = choice
  }
  return out
}

// Mescla os dados de uma etapa (seção a seção, campo a campo) e recalcula o
// que é derivado: total de pessoas, hospedagem e acomodação (ver
// applyEventDerived em lib/school/eventForm.ts).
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
  if ('aceita_espera' in evPatch) { if (evPatch.aceita_espera === 'sim') ev.aceita_espera = 'sim'; else delete ev.aceita_espera }
  const ctx = await loadEventFormContext(sb, app.school_id, app.class_id)
  if ('familia' in evPatch) ev.familia = await resolveLinks(sb, app, sanitizeMembers(evPatch.familia), ctx?.config ?? null)
  if ('escolhas' in evPatch && ctx?.config) {
    ev.escolhas = sanitizeChoices(evPatch.escolhas, ctx.config, eventDays(ctx.turma?.starts_at, ctx.turma?.ends_at))
  }
  updated.ev = ev
  const derived = ctx?.config ? applyEventDerived(ctx.config, updated) : updated
  Object.assign(updated, derived)
  const members = eventMembers(updated.ev as EventFormData)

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
  // Reabrir o link público neste aparelho volta para este rascunho (ver draftCookie.ts).
  if (app.class_id) await rememberDraft(slug, app.class_id, token).catch(() => {})
  return { success: true }
}

// Etapas "Seus dados" e "Quem vem com você": alguém da lista já está
// inscrito na turma? Mostra quem e por qual inscrição, antes de seguir.
// `forFamily` (etapa "Quem vem com você"): quem já tem inscrição própria
// sozinha e bate CPF + nascimento volta com `link` — o formulário oferece
// vincular à família em vez de bloquear.
export async function conferirDuplicidadeEvento(slug: string, token: string, people: DuplicateCheckPerson[], opts?: { forFamily?: boolean }) {
  const result = await getEditableSchoolApplication(token, slug)
  if ('error' in result) return { error: result.error, conflicts: [] }
  const { app, sb } = result
  if (!app.class_id) return { conflicts: [] }
  const ctx = opts?.forFamily ? await loadEventFormContext(sb, app.school_id, app.class_id) : null
  const conflicts = await findEventDuplicates(sb, {
    classId: app.class_id,
    excludeApplicationId: app.id,
    forFamily: !!opts?.forFamily,
    config: ctx?.config ?? null,
    people: people.slice(0, 21).map(p => ({
      nome: str(p.nome, 200), cpf: str(p.cpf, 20), email: str(p.email, 200), data_nascimento: str(p.data_nascimento, 10),
      linked_application_id: p.linked_application_id ? str(p.linked_application_id, 60) : null,
    })),
  })
  return { conflicts }
}

// Antes da tela de pagamento: ninguém paga por uma vaga que já acabou. Com
// vaga esgotada e lista de espera ligada, `waitlist` deixa o formulário
// oferecer a lista (ou, se a pessoa já aceitou, seguir pra ela sem pagar).
export async function conferirVagasEvento(slug: string, token: string): Promise<
  { error: string; waitlist?: boolean } | { success: true; waitlist?: boolean }
> {
  const result = await getEditableSchoolApplication(token, slug)
  if ('error' in result) return { error: result.error ?? 'Formulário não encontrado.' }
  const ctx = await loadEventFormContext(result.sb, result.app.school_id, result.app.class_id)
  if (!ctx?.config) return { error: 'Formulário não encontrado.' }
  const issue = await eventCapacityIssue(result.sb, result.app, ctx.config)
  if (!issue) return { success: true }
  const canWait = issue.full && ctx.config.waitlist
  if (canWait && readEventData(result.app.form_data as Record<string, unknown>)?.aceita_espera === 'sim') return { success: true, waitlist: true }
  return { error: issue.message, waitlist: canWait }
}

// Envio da inscrição (lógica em lib/school/eventSubmit.ts). Com Pix
// automático, quem conclui é a confirmação do pagamento (consultarPagamentoPix
// ou o webhook), não este botão.
export async function enviarInscricaoEvento(slug: string, token: string) {
  const result = await getEditableSchoolApplication(token, slug)
  if ('error' in result) return { error: result.error }
  return submitEventApplication(result.sb, result.app, slug)
}

type EventCharge = { amount: number; copyPaste: string | null; qrBase64: string | null; checkoutUrl: string | null; providerName: string }

// ── Pagamento automático (gateway) ──────────────────────────────────────────────

/** Gera (ou reaproveita) a cobrança do total na plataforma de quem recebe. Confere vagas antes: ninguém paga por vaga esgotada. */
export async function iniciarPagamentoPix(slug: string, token: string): Promise<{ error: string } | EventCharge> {
  const result = await getEditableSchoolApplication(token, slug)
  if ('error' in result) return { error: result.error ?? 'Formulário não encontrado.' }
  const { app, sb } = result
  const ctx = await loadEventFormContext(sb, app.school_id, app.class_id)
  if (!ctx?.config) return { error: 'Formulário não encontrado.' }
  const formData = (app.form_data as Record<string, unknown>) ?? {}
  const s1 = (formData.s1 as Record<string, string> | undefined) ?? {}
  const s5 = (formData.s5 as Record<string, string> | undefined) ?? {}
  if (readEventData(formData)?.aceite_termos !== 'sim') return { error: 'Confirme os termos do evento antes de pagar.' }
  const capacity = await eventCapacityIssue(sb, app, ctx.config)
  if (capacity) return { error: capacity.message }
  if (!(await automaticPaymentReady(sb, app.organization_id, app.school_id, ctx.config))) return { error: 'O pagamento automático não está disponível. Fale com a organização do evento.' }
  const price = priceForFormData(ctx.config, ctx.pricing, formData)
  if (price.total <= 0) return { error: 'Esta inscrição não tem valor a pagar.' }
  try {
    const charge = await getOrCreateEventCharge(sb, {
      organizationId: app.organization_id,
      schoolId: app.school_id,
      applicationId: app.id,
      amount: price.total,
      description: `${ctx.school.name}${ctx.turma?.name ? ` — ${ctx.turma.name}` : ''}: inscrição de ${s1.nome ?? ''}${price.lines.length > 1 ? ` (+${price.lines.length - 1})` : ''}`,
      payer: { name: (s1.nome ?? '').trim(), email: (s5.email ?? '').trim().toLowerCase(), taxId: (s5.cpf ?? '').replace(/\D/g, '') },
      returnPath: `/${slug}/formulario/${token}?pagamento=1`,
    })
    return {
      amount: Number(charge.amount), copyPaste: charge.pix_copy_paste, qrBase64: charge.pix_qr_base64,
      checkoutUrl: charge.checkout_url, providerName: getPaymentProvider(charge.provider)?.name ?? '',
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Não foi possível gerar o pagamento.' }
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
    // Plataforma fora do ar: segue pendente e a tela pergunta de novo.
    if (await confirmEventPayment(sb, row).catch(() => false)) {
      const paid = { ...row, status: 'paid' as const, paid_at: row.paid_at ?? new Date().toISOString() }
      const sent = await submitEventApplication(sb, app, slug, paid)
      if ('error' in sent) return { error: sent.error }
      return { status: 'enviado', names: sent.names }
    }
  }
  return { status: 'pending' }
}
