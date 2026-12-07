import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getSupabaseCookieOptions } from '@/lib/supabase/cookie-options'
import { createAdminClient } from '@/lib/supabase/admin'

// Link do e-mail "Esqueci minha senha" (login/actions → solicitarRedefinicaoSenha).
// Valida o token de recuperação, abre a sessão e marca must_change_password —
// o layout do admin então leva direto pra /[slug]/primeiro-acesso, a mesma
// tela de "defina sua senha" do primeiro login. Link vencido/usado volta pro
// login com aviso.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const tokenHash = searchParams.get('token_hash')
  if (!tokenHash) return NextResponse.redirect(`${origin}/login?reset=invalid`)

  const cookiesToSet: Array<{ name: string; value: string; options?: Record<string, unknown> }> = []
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: getSupabaseCookieOptions(request.nextUrl.hostname),
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookies: Array<{ name: string; value: string; options?: Record<string, unknown> }>) { cookiesToSet.push(...cookies) },
      },
    },
  )

  const { data, error } = await supabase.auth.verifyOtp({ type: 'recovery', token_hash: tokenHash })
  if (error || !data.user) return NextResponse.redirect(`${origin}/login?reset=invalid`)

  const db = createAdminClient()
  await db.auth.admin.updateUserById(data.user.id, {
    user_metadata: { ...(data.user.user_metadata ?? {}), must_change_password: true },
  })

  // Destino: a base da pessoa (o layout redireciona pro primeiro-acesso).
  const { data: rows } = await db.from('organization_users')
    .select('organization_id, roles(name), organizations(slug)')
    .eq('user_id', data.user.id).eq('active', true)
  const list = (rows ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null; organizations: { slug: string } | null }>
  const slug = list.find(r => r.organizations?.slug)?.organizations?.slug
  const dest = slug ? `/${slug}/primeiro-acesso` : '/bases'

  const response = NextResponse.redirect(`${origin}${dest}`)
  for (const { name, value, options } of cookiesToSet) {
    response.cookies.set(name, value, options as Parameters<typeof response.cookies.set>[2])
  }
  return response
}
