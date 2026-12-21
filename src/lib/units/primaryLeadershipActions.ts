'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { getLeaderships, PRIMARY_LEADERSHIP_MANAGERS } from './primaryLeadership'

type Result = { ok: true } | { error: string }
// Como o papel aparece no registro ("definida por Maria (DH) em ...").
const ROLE_SHORT: Record<string, string> = { superadmin: 'Superadmin', admin_base: 'Administração', lider_base: 'Liderança da base', dh: 'DH' }

/**
 * Marca a liderança principal de `targetUserId`. Pode o próprio líder ou a
 * gestão (superadmin, admin_base, lider_base, dh). Registra quem mudou.
 */
export async function definirLiderancaPrincipal(
  orgId: string, slug: string, targetUserId: string, unitType: 'school' | 'ministry', unitId: string,
): Promise<Result> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Sessão expirada — entre de novo.' }
  const { role } = await getCurrentOrganizationRole(supabase, user.id, orgId)
  const isSelf = user.id === targetUserId
  if (!isSelf && !(role && PRIMARY_LEADERSHIP_MANAGERS.includes(role))) return { error: 'Você não pode mudar a liderança principal dessa pessoa.' }

  const unit = (await getLeaderships(orgId, targetUserId)).find(l => l.type === unitType && l.id === unitId)
  if (!unit) return { error: 'Essa pessoa não lidera essa unidade.' }

  const sb = createAdminClient()
  const { data: current } = await sb.from('organization_users').select('id, primary_leadership_type, primary_leadership_id')
    .eq('organization_id', orgId).eq('user_id', targetUserId).maybeSingle()
  if (!current) return { error: 'Login não encontrado nesta base.' }
  if (current.primary_leadership_type === unitType && current.primary_leadership_id === unitId) return { ok: true }

  const now = new Date().toISOString()
  const meta = user.user_metadata as { full_name?: string } | undefined
  await Promise.all([
    sb.from('organization_users').update({ primary_leadership_type: unitType, primary_leadership_id: unitId, updated_at: now }).eq('id', current.id),
    // A principal vira a "área" do cadastro (antes ficava a última liderança assumida).
    sb.from('staff_profiles').update({ area: unit.name, role_title: 'Líder', updated_at: now }).eq('organization_id', orgId).eq('user_id', targetUserId),
    sb.from('leadership_primary_changes').insert({
      organization_id: orgId, user_id: targetUserId, unit_type: unitType, unit_id: unitId, unit_name: unit.name,
      changed_by: user.id, changed_by_name: meta?.full_name || user.email || null,
      changed_by_role: isSelf ? null : (ROLE_SHORT[role ?? ''] ?? role),
    }),
  ])
  revalidatePath(`/${slug}/conta`)
  revalidatePath(`/${slug}/pessoas`, 'layout')
  return { ok: true }
}
