'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { redirect } from 'next/navigation'
import { validatePhoneValue } from '@/lib/phone'

// Troca obrigatória da senha provisória (must_change_password). Feita no
// servidor, com a sessão dos cookies: antes era no navegador e qualquer
// recusa do Supabase (ex.: senha nova igual à provisória) virava um toast
// que nem aparecia nesta tela (fora do layout do admin) — a pessoa ficava
// presa no primeiro acesso sem saber por quê.
export async function definirSenhaInicial(slug: string, _prev: { error: string } | null, formData: FormData): Promise<{ error: string }> {
  const password = (formData.get('password') as string) ?? ''
  const confirm = (formData.get('confirm') as string) ?? ''
  if (password.length < 6) return { error: 'A senha precisa ter pelo menos 6 caracteres.' }
  if (password !== confirm) return { error: 'A confirmação não confere com a senha.' }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Sua sessão expirou. Toque em "Sair" e entre de novo.' }

  const { error } = await supabase.auth.updateUser({ password, data: { must_change_password: false } })
  if (error) {
    if (error.code === 'same_password') return { error: 'Essa é a senha provisória que você recebeu. Escolha uma senha diferente.' }
    if (error.code === 'weak_password') return { error: 'Senha muito fraca. Use pelo menos 6 caracteres, misturando letras e números.' }
    if (error.code === 'session_not_found' || error.code === 'session_expired') return { error: 'Sua sessão expirou. Toque em "Sair" e entre de novo.' }
    console.error('[primeiro-acesso] updateUser', error.code, error.message)
    return { error: 'Não foi possível salvar a senha. Tente de novo em instantes.' }
  }
  // Volta pro /primeiro-acesso: o servidor decide ali se ainda falta
  // completar o cadastro (telefone) antes de liberar o dashboard.
  redirect(`/${slug}/primeiro-acesso`)
}

// Completa o que falta no cadastro de quem entrou pela primeira vez com um
// perfil mínimo (ex.: "Criar obreiro" em Obreiros só pede nome + e-mail) —
// ver checagem de telefone em page.tsx, que decide se essa etapa aparece.
export async function completarCadastroInicial(formData: FormData): Promise<{ error: string } | { ok: true }> {
  const phoneResult = validatePhoneValue((formData.get('phone') as string) ?? '')
  if ('error' in phoneResult) return phoneResult
  const phone = phoneResult.value
  if (!phone) return { error: 'Informe um telefone.' }
  const birthDate = (formData.get('birth_date') as string) || null

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Sessão expirada — faça login novamente.' }

  const db = createAdminClient()
  const { data: profiles } = await db.from('staff_profiles').select('person_id').eq('user_id', user.id)
  const personId = profiles?.[0]?.person_id
  if (!personId) return { error: 'Perfil não encontrado.' }

  const { data: existing } = await db.from('person_contacts')
    .select('id').eq('person_id', personId).eq('type', 'whatsapp').maybeSingle()
  if (existing) {
    await db.from('person_contacts').update({ value: phone, is_primary: true }).eq('id', existing.id)
  } else {
    await db.from('person_contacts').insert({ person_id: personId, type: 'whatsapp', value: phone, is_primary: true })
  }

  if (birthDate) {
    await db.from('people').update({ birth_date: birthDate }).eq('id', personId)
  }

  return { ok: true }
}
