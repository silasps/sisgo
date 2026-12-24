import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { getRolePreview } from '@/lib/role-preview'
import { canEditStaffApplicationData } from '@/lib/auth/permissions'
import { getSchoolLink, type UnitAccessContext } from '@/lib/auth/unit-access'

// Quem corrige os dados do formulário de inscrição de aluno (lápis de cada
// seção e a tela "Preencher / editar formulário") — decisão do usuário
// (2026-12-23):
// - DH (e superadmin) sempre;
// - o líder da escola só enquanto a inscrição está em andamento. Aprovada,
//   reprovada ou cancelada, o processo terminou e só o DH muda.
// Os demais que veem a inscrição (obreiros da escola, liderança da base)
// só visualizam.
export const SCHOOL_APPLICATION_OPEN_STATUSES = ['rascunho', 'enviado', 'em_analise']

export type SchoolApplicationEditAccess = {
  canEdit: boolean
  /** É líder da escola, mas a inscrição já terminou — só o DH pode mudar. */
  lockedForLeader: boolean
}

export async function getSchoolApplicationEditAccess(
  ctx: UnitAccessContext,
  app: { school_id: string | null; status: string },
): Promise<SchoolApplicationEditAccess> {
  if (canEditStaffApplicationData(ctx.role)) return { canEdit: true, lockedForLeader: false }
  const isLeader = !!app.school_id && (await getSchoolLink(ctx, app.school_id)) === 'lider'
  if (!isLeader) return { canEdit: false, lockedForLeader: false }
  const open = SCHOOL_APPLICATION_OPEN_STATUSES.includes(app.status)
  return { canEdit: open, lockedForLeader: !open }
}

export async function assertCanEditSchoolApplicationData(organizationId: string, applicationId: string): Promise<string> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('unauthorized')

  const { data: orgUsers } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)
  const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const role = memberships.find(m => m.roles?.name === 'superadmin')?.roles?.name
    ?? memberships.find(m => m.organization_id === organizationId)?.roles?.name
    ?? ''
  const preview = await getRolePreview(role)

  const { data: app } = await createAdminClient()
    .from('school_applications')
    .select('school_id, status')
    .eq('id', applicationId)
    .eq('organization_id', organizationId)
    .maybeSingle()
  if (!app) throw new Error('not_found')

  const access = await getSchoolApplicationEditAccess(
    { userId: user.id, orgId: organizationId, role: preview?.role ?? role, preview },
    app as { school_id: string | null; status: string },
  )
  if (!access.canEdit) throw new Error('forbidden')
  return user.id
}

// Grava campos no form_data (seção → campos), preservando o resto. Correção
// não desfaz decisão: só volta pra 'em_analise' se ainda estiver em andamento.
export async function saveSchoolApplicationFields(params: {
  organizationId: string
  applicationId: string
  userId: string
  updates: Record<string, Record<string, string>>
}): Promise<{ error?: string }> {
  const db = createAdminClient()
  const { data: current } = await db
    .from('school_applications')
    .select('form_data, status')
    .eq('id', params.applicationId)
    .eq('organization_id', params.organizationId)
    .maybeSingle()
  if (!current) return { error: 'Inscrição não encontrada.' }

  const merged: Record<string, unknown> = { ...((current.form_data as Record<string, unknown>) ?? {}) }
  for (const [section, fields] of Object.entries(params.updates)) {
    merged[section] = { ...((merged[section] as Record<string, unknown>) ?? {}), ...fields }
  }

  const statusPatch = ['enviado', 'em_analise'].includes(current.status as string) ? { status: 'em_analise' } : {}
  const { error } = await db
    .from('school_applications')
    .update({ form_data: merged, edited_by: params.userId, edited_at: new Date().toISOString(), ...statusPatch })
    .eq('id', params.applicationId)
  if (error) return { error: 'Não foi possível salvar. Tente novamente.' }
  return {}
}
