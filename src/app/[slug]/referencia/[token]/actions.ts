'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { findReplacedReference } from '@/lib/staff/referenceForms'

export async function salvarReferencia(token: string, data: Record<string, unknown>) {
  const sb = createAdminClient()

  const { data: ref } = await sb
    .from('reference_forms')
    .select('id, status, token_expires_at, school_application_id')
    .eq('token', token)
    .single()

  if (!ref) {
    // Trocaram a pessoa com o formulário já aberto na tela dela.
    if (await findReplacedReference(sb, token)) return { error: 'Este pedido foi passado para outra pessoa. Você não precisa mais responder.' }
    return { error: 'Formulário não encontrado.' }
  }
  if (ref.status === 'enviado') return { error: 'Este formulário já foi preenchido.' }
  if (new Date(ref.token_expires_at) < new Date()) return { error: 'Este link expirou.' }

  await sb.from('reference_forms')
    .update({ form_data: data, status: 'enviado' })
    .eq('id', ref.id)

  return { success: true }
}
