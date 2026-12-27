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
 * nunca reabre (e apaga) uma resposta que chegou com a tela já aberta.
 * `rotate`: troca o link, e o anterior deixa de valer (mudou quem responde).
 */
export async function getPendingReferenceForm(
  sb: SupabaseClient, staffApplicationId: string, type: ReferenceType, rotate = false,
): Promise<{ token: string; expiresAt: string } | { error: string }> {
  const { data: existing, error } = await sb.from('reference_forms').select('id, status')
    .eq('staff_application_id', staffApplicationId).eq('type', type).maybeSingle()
  if (error) return { error: 'Não foi possível consultar o pedido. Tente de novo.' }
  if (existing?.status === 'enviado') return { error: ALREADY_ANSWERED }
  if (existing && rotate) {
    const { data: updated, error: updateError } = await sb.from('reference_forms')
      .update({ token: await newToken(), token_expires_at: newExpiry() })
      .eq('id', existing.id).eq('status', 'pendente')
      .select('token, token_expires_at').maybeSingle()
    if (updateError) return { error: 'Não foi possível gerar o link.' }
    if (!updated) return { error: ALREADY_ANSWERED }
    return { token: updated.token, expiresAt: updated.token_expires_at }
  }
  const result = await getOrCreateReferenceForm(sb, staffApplicationId, type)
  return result.token ? { token: result.token, expiresAt: result.expiresAt! } : { error: result.error ?? 'Não foi possível gerar o link.' }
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
