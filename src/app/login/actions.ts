'use server'

import { createClient } from '@/lib/supabase/server'
import { headers } from 'next/headers'

type AuthLikeError = {
  message?: string
  name?: string
  status?: number
  code?: string
}

function toAuthLikeError(error: unknown): AuthLikeError {
  if (error instanceof Error) {
    const withStatus = error as Error & { status?: number; code?: string }
    return {
      message: error.message,
      name: error.name,
      status: withStatus.status,
      code: withStatus.code,
    }
  }

  if (typeof error === 'object' && error !== null) return error as AuthLikeError
  return { message: String(error) }
}

function isConnectionError(error: AuthLikeError | null | undefined) {
  const message = error?.message?.toLowerCase() ?? ''
  const name = error?.name?.toLowerCase() ?? ''
  const code = error?.code?.toLowerCase() ?? ''

  return (
    error?.status === 0 ||
    name.includes('retryable') ||
    message.includes('fetch failed') ||
    message.includes('timeout') ||
    message.includes('network') ||
    message.includes('connect timeout') ||
    code.includes('und_err_connect_timeout')
  )
}

function authErrorMessage(error: AuthLikeError | null | undefined, fallback: string) {
  if (isConnectionError(error)) {
    return 'Não foi possível conectar ao servidor de autenticação. Verifique sua internet, VPN/firewall ou tente novamente em instantes.'
  }

  return fallback
}

function normalizeSiteUrl(url: string) {
  const cleanUrl = url.trim().replace(/^['"]|['"]$/g, '')
  const withProtocol = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`

  try {
    const parsed = new URL(withProtocol)
    return parsed.origin
  } catch {
    return null
  }
}

function isLocalSiteUrl(url: string) {
  const normalized = normalizeSiteUrl(url)
  return !!normalized && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)
}

async function getSiteUrl() {
  const hdrs = await headers()
  const host = hdrs.get('x-forwarded-host') || hdrs.get('host')
  if (
    process.env.NEXT_PUBLIC_SITE_URL
    && (!isLocalSiteUrl(process.env.NEXT_PUBLIC_SITE_URL) || host?.includes('localhost'))
  ) {
    const siteUrl = normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL)
    if (siteUrl) return siteUrl
  }

  const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
  if (vercelUrl) {
    const siteUrl = normalizeSiteUrl(vercelUrl)
    if (siteUrl) return siteUrl
  }

  if (host) {
    const proto = hdrs.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https'
    const siteUrl = normalizeSiteUrl(`${proto}://${host.split(',')[0].trim()}`)
    if (siteUrl) return siteUrl
  }

  return 'http://localhost:3000'
}

export async function login(formData: FormData) {
  const supabase = await createClient()

  let authResult
  try {
    authResult = await supabase.auth.signInWithPassword({
      email: String(formData.get('email') ?? '').trim(),
      password: formData.get('password') as string,
    })
  } catch (error) {
    return { error: authErrorMessage(toAuthLikeError(error), 'E-mail ou senha inválidos.') }
  }

  const { data, error } = authResult

  if (error) return { error: authErrorMessage(error, 'E-mail ou senha inválidos.') }
  if (!data.session) return { error: 'E-mail ou senha inválidos.' }

  const { data: orgUsers, error: orgError } = await supabase
    .from('organization_users')
    .select('roles(name), organization_id')
    .eq('user_id', data.user.id)
    .eq('active', true)

  if (orgError || !orgUsers?.length) {
    return { redirectTo: '/bases' }
  }

  const rows = orgUsers as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const roleNames = rows.map(row => row.roles?.name).filter(Boolean)

  if (roleNames.includes('superadmin')) return { redirectTo: '/superadmin' }
  if (roleNames.includes('supervisor_bases')) return { redirectTo: '/supervisor' }

  // Para todos os outros roles: redirecionar para a org do usuário
  const orgId = rows.find(row => row.organization_id)?.organization_id
  if (!orgId) return { redirectTo: '/bases' }

  const { data: org } = await supabase
    .from('organizations')
    .select('slug')
    .eq('id', orgId)
    .single()

  if (!org?.slug) return { redirectTo: '/bases' }

  return { redirectTo: `/${org.slug}/dashboard` }
}

export async function getLoginRedirect() {
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()

  if (error || !user) return { error: 'Sessão não encontrada. Faça login novamente.' }

  const { data: orgUsers, error: orgError } = await supabase
    .from('organization_users')
    .select('roles(name), organization_id')
    .eq('user_id', user.id)
    .eq('active', true)

  if (orgError || !orgUsers?.length) {
    return { redirectTo: '/bases' }
  }

  const rows = orgUsers as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const roleNames = rows.map(row => row.roles?.name).filter(Boolean)

  if (roleNames.includes('superadmin')) return { redirectTo: '/superadmin' }
  if (roleNames.includes('supervisor_bases')) return { redirectTo: '/supervisor' }

  const orgId = rows.find(row => row.organization_id)?.organization_id
  if (!orgId) return { redirectTo: '/bases' }

  const { data: org } = await supabase
    .from('organizations')
    .select('slug')
    .eq('id', orgId)
    .single()

  if (!org?.slug) return { redirectTo: '/bases' }

  return { redirectTo: `/${org.slug}/dashboard` }
}

export async function loginWithGoogle() {
  const supabase = await createClient()
  const siteUrl = await getSiteUrl()
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${siteUrl}/auth/callback`,
      skipBrowserRedirect: true,
    },
  })
  if (error || !data.url) return { error: error?.message || 'Não foi possível iniciar o login com Google.' }
  return { redirectTo: data.url }
}

export async function register(formData: FormData) {
  const supabase = await createClient()

  const email = String(formData.get('email') ?? '').trim()
  const password = formData.get('password') as string
  const name = formData.get('name') as string

  if (password.length < 6) return { error: 'A senha precisa ter pelo menos 6 caracteres.' }

  let signUpResult
  try {
    signUpResult = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: name } },
    })
  } catch (error) {
    return {
      error: authErrorMessage(
        toAuthLikeError(error),
        'Não foi possível criar a conta agora. Tente novamente em instantes.'
      ),
    }
  }

  const { data: signUpData, error } = signUpResult

  if (error) {
    if (isConnectionError(error)) return { error: authErrorMessage(error, error.message) }
    if (error.message.includes('already registered')) return { error: 'Este e-mail já está cadastrado.' }
    return { error: error.message }
  }

  const needsEmailConfirm = !signUpData?.session
  return { success: true, needsEmailConfirm }
}

// "Esqueci minha senha": gera o link de recuperação no Supabase (admin) e
// manda pelo nosso e-mail (Brevo). O link aponta pra /auth/redefinir-senha,
// que valida o token e cai na tela de definir senha nova (primeiro-acesso).
// Resposta sempre igual, exista ou não o e-mail — não revela quem tem conta.
export async function solicitarRedefinicaoSenha(emailRaw: string): Promise<{ ok: true } | { error: string }> {
  const email = emailRaw.trim().toLowerCase()
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: 'Informe um e-mail válido.' }

  const { createAdminClient } = await import('@/lib/supabase/admin')
  const db = createAdminClient()
  const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email })
  if (error || !data?.properties?.hashed_token || !data.user) return { ok: true }

  const { data: orgRow } = await db.from('organization_users')
    .select('organization_id, organizations(name)').eq('user_id', data.user.id).eq('active', true)
    .not('organization_id', 'is', null).limit(1).maybeSingle()
  const org = (orgRow as unknown as { organization_id: string; organizations: { name: string } | null } | null)

  const siteUrl = await getSiteUrl()
  const fullName = (data.user.user_metadata as { full_name?: string } | null)?.full_name ?? ''
  const { sendPasswordResetEmail } = await import('@/lib/email/sendPasswordResetEmail')
  await sendPasswordResetEmail({
    to: email,
    name: fullName.trim().split(/\s+/)[0] || '',
    organizationId: org?.organization_id ?? null,
    organizationName: org?.organizations?.name ?? 'SISGO',
    resetUrl: `${siteUrl}/auth/redefinir-senha?token_hash=${encodeURIComponent(data.properties.hashed_token)}`,
  })
  return { ok: true }
}
