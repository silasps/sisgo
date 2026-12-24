import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { normalizeRoute, roleGroup } from '@/lib/research/usage'

// Recebe "tela aberta" do ScreenViewTracker e soma 1 na contagem do dia
// (organização × tela × grupo de papel). Não guarda usuário, hora nem IP.
// Visualização como outro papel (superadmin em preview) não conta.
export async function POST(request: Request) {
  let path = '', tab: string | null = null
  try {
    const body = await request.json() as { path?: unknown; tab?: unknown }
    path = typeof body.path === 'string' ? body.path : ''
    tab = typeof body.tab === 'string' ? body.tab : null
  } catch {
    return new NextResponse(null, { status: 400 })
  }
  const slug = path.split('/').filter(Boolean)[0]
  const route = normalizeRoute(path, tab)
  if (!slug || !route) return new NextResponse(null, { status: 400 })

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new NextResponse(null, { status: 401 })

  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) return new NextResponse(null, { status: 404 })
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!role || preview) return new NextResponse(null, { status: 204 })

  const { error } = await db.rpc('bump_screen_view', { p_org: org.id, p_route: route, p_group: roleGroup(role) })
  if (error) console.error('[uso/tela] bump_screen_view:', error.message)
  return new NextResponse(null, { status: 204 })
}
