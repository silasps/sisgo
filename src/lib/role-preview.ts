import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'

export const ROLE_PREVIEW_COOKIE = 'sisgo_preview_role'
export const ROLE_PREVIEW_SCHOOL_COOKIE = 'sisgo_preview_school'
export const ROLE_PREVIEW_MINISTRY_COOKIE = 'sisgo_preview_ministry'

export const ROLE_PREVIEW_OPTIONS = [
  { value: 'superadmin', label: 'Super admin' },
  { value: 'lider_base', label: 'Líder da Base' },
  { value: 'dh', label: 'Líder de Ministério (DH)' },
  { value: 'secretaria', label: 'Secretaria / Administrativo' },
  { value: 'hospitalidade', label: 'Hospitalidade' },
  { value: 'cozinha', label: 'Cozinha' },
  { value: 'lider_eted', label: 'Líder de Escola' },
  { value: 'obreiro_eted', label: 'Obreiro de Escola' },
  { value: 'aluno', label: 'Aluno' },
  { value: 'associado', label: 'Associado' },
  { value: 'lider_ministerio', label: 'Líder de Ministério' },
  { value: 'obreiro_ministerio', label: 'Obreiro de Ministério' },
] as const

const ROLE_VALUES = new Set(ROLE_PREVIEW_OPTIONS.map(option => option.value))

export type RolePreviewValue = (typeof ROLE_PREVIEW_OPTIONS)[number]['value']

export type RolePreview = {
  role: RolePreviewValue
  schoolId: string | null
  ministryId: string | null
  /** "Líder de Ministério" com o ministério do DH escolhido: vira `dh` (mesma visão do DH), lidando esse ministério. */
  asDhUnitLeader?: boolean
}

/**
 * De quem são os dados que a tela LÊ. No "Visualizar como", uma pessoa qualquer
 * daquele papel: nada do superadmin (vínculos, pedidos, reservas, papéis extras)
 * pode aparecer, então vale um id que não é de ninguém. Só para leitura —
 * quem grava é sempre o usuário real.
 */
const NOBODY = '00000000-0000-0000-0000-000000000000'
export const isSimulatingRole = (preview: RolePreview | null): preview is RolePreview => !!preview && preview.role !== 'superadmin'
export function previewViewerId(preview: RolePreview | null, userId: string | null | undefined): string {
  return isSimulatingRole(preview) ? NOBODY : userId ?? ''
}

function safeRedirectTo(value: FormDataEntryValue | null) {
  if (typeof value !== 'string') return null
  if (!value.startsWith('/') || value.startsWith('//')) return null
  return value
}

async function currentUserIsSuperAdmin() {
  const { createClient } = await import('@/lib/supabase/server')
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false

  const { data } = await supabase
    .from('organization_users')
    .select('roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)

  return (data ?? []).some(row => (row.roles as unknown as { name: string } | null)?.name === 'superadmin')
}

export async function getRolePreview(realRole: string): Promise<RolePreview | null> {
  if (realRole !== 'superadmin') return null

  const cookieStore = await cookies()
  const role = cookieStore.get(ROLE_PREVIEW_COOKIE)?.value
  if (!role || !ROLE_VALUES.has(role as RolePreviewValue)) return null

  const ministryId = cookieStore.get(ROLE_PREVIEW_MINISTRY_COOKIE)?.value ?? null
  if (role === 'lider_ministerio' && ministryId) {
    // Líder do ministério do DH tem o papel DH (lib/units/leadership).
    const { createAdminClient } = await import('@/lib/supabase/admin')
    const { data } = await createAdminClient().from('ministries').select('is_dh_unit').eq('id', ministryId).maybeSingle()
    if (data?.is_dh_unit) return { role: 'dh', schoolId: null, ministryId, asDhUnitLeader: true }
  }

  return {
    role: role as RolePreviewValue,
    schoolId: cookieStore.get(ROLE_PREVIEW_SCHOOL_COOKIE)?.value ?? null,
    ministryId,
  }
}

export async function setRolePreview(formData: FormData) {
  'use server'
  if (!await currentUserIsSuperAdmin()) return

  const role = formData.get('role') as string
  const scopeId = (formData.get('scope_id') as string | null) || ''
  const redirectTo = safeRedirectTo(formData.get('redirect_to'))
  const cookieStore = await cookies()

  if (!ROLE_VALUES.has(role as RolePreviewValue)) return
  const schoolId = role === 'lider_eted' || role === 'obreiro_eted' || role === 'aluno' ? scopeId : ''
  const ministryId = role === 'lider_ministerio' || role === 'obreiro_ministerio' ? scopeId : ''

  const options = { path: '/', sameSite: 'lax' as const }
  cookieStore.set(ROLE_PREVIEW_COOKIE, role, options)
  cookieStore.set(ROLE_PREVIEW_SCHOOL_COOKIE, schoolId, options)
  cookieStore.set(ROLE_PREVIEW_MINISTRY_COOKIE, ministryId, options)

  // O cache de rota do Next (client router cache) não sabe que o cookie de
  // preview mudou — sem isso, "Aplicar" redirecionando pra uma URL já
  // visitada (ex.: /dashboard) podia servir a versão em cache de ANTES da
  // troca de papel/ministério (ex.: anúncio some, painel de outro cargo).
  revalidatePath('/', 'layout')

  if (redirectTo) redirect(redirectTo)
}

export async function clearRolePreview(formData: FormData) {
  'use server'
  const cookieStore = await cookies()
  const redirectTo = safeRedirectTo(formData.get('redirect_to'))

  if (!await currentUserIsSuperAdmin()) return
  cookieStore.delete(ROLE_PREVIEW_COOKIE)
  cookieStore.delete(ROLE_PREVIEW_SCHOOL_COOKIE)
  cookieStore.delete(ROLE_PREVIEW_MINISTRY_COOKIE)

  revalidatePath('/', 'layout')

  if (redirectTo) redirect(redirectTo)
}
