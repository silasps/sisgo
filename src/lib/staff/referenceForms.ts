import type { SupabaseClient } from '@supabase/supabase-js'
import { headers } from 'next/headers'

export type ReferenceType = 'pastor' | 'amigo' | 'lideranca_experiencia' | 'responsavel'

const newExpiry = () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
async function newToken() {
  const { randomBytes } = await import('node:crypto')
  return randomBytes(32).toString('hex')
}

const ALREADY_ANSWERED = 'Esta recomendação já foi respondida. Atualize a página para ver.'

/**
 * Link de um pedido ainda sem resposta. Diferente de getOrCreateReferenceForm,
 * nunca reabre (e apaga) uma resposta que já chegou.
 */
export async function getPendingReferenceForm(
  sb: SupabaseClient, staffApplicationId: string, type: ReferenceType,
): Promise<{ token: string; expiresAt: string } | { error: string }> {
  const { data: existing, error } = await sb.from('reference_forms').select('status')
    .eq('staff_application_id', staffApplicationId).eq('type', type).maybeSingle()
  if (error) return { error: 'Não foi possível consultar o pedido. Tente de novo.' }
  if (existing?.status === 'enviado') return { error: ALREADY_ANSWERED }
  const result = await getOrCreateReferenceForm(sb, staffApplicationId, type)
  return result.token ? { token: result.token, expiresAt: result.expiresAt! } : { error: result.error ?? 'Não foi possível gerar o link.' }
}

export type PreviousAnswer = {
  nome: string; form_data: Record<string, unknown> | null; substituida_em: string
  reviewed_at: string | null; reviewed_by: string | null; review_notes: string | null
}

/**
 * Link novo porque mudou quem responde: o anterior deixa de valer e fica em
 * previous_tokens. Se já havia resposta (`replaceAnswer`), ela vai para
 * previous_answers na mesma gravação, e o pedido volta a ficar pendente.
 */
export async function reassignReferenceForm(
  sb: SupabaseClient, staffApplicationId: string, type: ReferenceType,
  opts: { currentName: string; replaceAnswer: boolean },
): Promise<{ token: string; expiresAt: string } | { error: string }> {
  const { data: current, error } = await sb.from('reference_forms')
    .select('id, token, status, form_data, reviewed_at, reviewed_by, review_notes, previous_tokens, previous_answers')
    .eq('staff_application_id', staffApplicationId).eq('type', type).maybeSingle()
  if (error) return { error: 'Não foi possível consultar o pedido. Tente de novo.' }
  if (!current) return getPendingReferenceForm(sb, staffApplicationId, type)
  const answered = current.status === 'enviado'
  // A resposta chegou com a tela aberta: quem trocava ainda não a viu.
  if (answered && !opts.replaceAnswer) return { error: ALREADY_ANSWERED }

  const previous: PreviousAnswer = {
    nome: opts.currentName, form_data: current.form_data, substituida_em: new Date().toISOString(),
    reviewed_at: current.reviewed_at, reviewed_by: current.reviewed_by, review_notes: current.review_notes,
  }
  const { data: updated, error: updateError } = await sb.from('reference_forms').update({
    token: await newToken(), token_expires_at: newExpiry(),
    previous_tokens: [...(current.previous_tokens ?? []), current.token],
    ...(answered ? {
      status: 'pendente', form_data: null, reviewed_at: null, reviewed_by: null, review_notes: null,
      previous_answers: [...(current.previous_answers ?? []), previous],
    } : {}),
  }).eq('id', current.id).eq('status', current.status).eq('token', current.token)
    .select('token, token_expires_at').maybeSingle()
  if (updateError) return { error: 'Não foi possível gerar o link.' }
  if (!updated) return { error: 'O pedido mudou enquanto você editava. Atualize a página.' }
  return { token: updated.token, expiresAt: updated.token_expires_at }
}

/** O link era de alguém que o DH trocou por outra pessoa? */
export async function findReplacedReference(
  sb: SupabaseClient, token: string,
): Promise<{ organizationId: string } | null> {
  if (!/^[0-9a-f]{32,128}$/.test(token)) return null
  const { data } = await sb.from('reference_forms').select('staff_applications(organization_id)')
    .contains('previous_tokens', [token]).limit(1).maybeSingle()
  const app = data?.staff_applications as unknown as { organization_id: string } | null | undefined
  return app ? { organizationId: app.organization_id } : null
}

/** Em nome de quem o pedido sai (ministério, escola ou a instituição) e para onde vai a resposta. */
export async function getReferenceEmailContext(
  sb: SupabaseClient, organizationId: string, app: { ministry_id: string | null; school_id: string | null } | null,
): Promise<{ contextLabel: string; replyTo: string }> {
  const { data: org } = await sb.from('organizations').select('name, email').eq('id', organizationId).maybeSingle()
  let contextLabel = org?.name ?? 'Organização'
  if (app?.ministry_id) {
    const { data: ministry } = await sb.from('ministries').select('name').eq('id', app.ministry_id).maybeSingle()
    if (ministry?.name) contextLabel = ministry.name
  } else if (app?.school_id) {
    const { data: school } = await sb.from('schools').select('name').eq('id', app.school_id).maybeSingle()
    if (school?.name) contextLabel = school.name
  }
  const replyTo = org?.email || 'noreply@sisgomission.com'
  return { contextLabel, replyTo }
}

export async function getOrCreateReferenceForm(
  sb: SupabaseClient,
  staffApplicationId: string,
  type: ReferenceType
): Promise<
  | { token: string; expiresAt: string; error?: undefined }
  | { error: string; token?: undefined; expiresAt?: undefined }
> {
  const { data: existing } = await sb
    .from('reference_forms')
    .select('id, token, token_expires_at, status')
    .eq('staff_application_id', staffApplicationId)
    .eq('type', type)
    .maybeSingle()

  if (existing?.status === 'pendente') {
    // Link vencido sem resposta: mesmo link, prazo novo.
    if (new Date(existing.token_expires_at) < new Date()) {
      const expiresAt = newExpiry()
      const { error } = await sb.from('reference_forms').update({ token_expires_at: expiresAt }).eq('id', existing.id)
      if (error) return { error: 'Não foi possível renovar o link.' }
      return { token: existing.token, expiresAt }
    }
    return { token: existing.token, expiresAt: existing.token_expires_at }
  }

  if (existing) {
    // Já foi respondida — "gerar novo link" reabre a MESMA referência (não
    // cria uma segunda linha) e limpa a resposta anterior, já que o novo
    // envio vai substituí-la. A conferência do DH valia para a resposta antiga.
    const token = await newToken()
    const expiresAt = newExpiry()
    const { data: updated } = await sb
      .from('reference_forms')
      .update({ token, token_expires_at: expiresAt, status: 'pendente', form_data: null, reviewed_at: null, reviewed_by: null, review_notes: null })
      .eq('id', existing.id)
      .select('token, token_expires_at')
      .single()
    if (!updated) return { error: 'Não foi possível gerar o link.' }
    return { token: updated.token, expiresAt: updated.token_expires_at }
  }

  const { data: created } = await sb
    .from('reference_forms')
    .insert({ staff_application_id: staffApplicationId, type })
    .select('token, token_expires_at')
    .single()

  if (!created) return { error: 'Não foi possível gerar o link.' }
  return { token: created.token, expiresAt: created.token_expires_at }
}

export async function buildReferenceUrl(slug: string, token: string): Promise<string> {
  const hdrs = await headers()
  const host = hdrs.get('host') ?? 'localhost:3000'
  const protocol = host.startsWith('localhost') ? 'http' : 'https'
  return `${protocol}://${host}/${slug}/referencia/${token}`
}
