import { createAdminClient } from '@/lib/supabase/admin'
import type { PrimaryChange } from './primaryLeadershipFormat'
export type { PrimaryChange } from './primaryLeadershipFormat'

// Liderança principal (migration 188): quem lidera mais de um ministério ou
// escola marca qual é a principal, onde tem mais atuação. Fica em
// organization_users (primary_leadership_type/id). Quem define: o próprio
// líder (Minha conta) ou a gestão — superadmin, admin_base, lider_base, dh
// (ficha da pessoa, aba Acesso). Cada mudança vai para
// leadership_primary_changes e aparece para o líder ("definida por X em ...").
// A principal também vira a "área" do cadastro (staff_profiles.area).
// Com uma liderança só, ela é a principal sem precisar marcar.

export const PRIMARY_LEADERSHIP_MANAGERS = ['superadmin', 'admin_base', 'lider_base', 'dh']

export type Leadership = { type: 'school' | 'ministry'; id: string; name: string }
export type PrimaryLeadershipInfo = {
  leaderships: Leadership[]
  /** Principal válida (marcada e ainda liderada), ou a única liderança. */
  primary: Leadership | null
  /** Foi marcada (e não só deduzida por haver uma liderança só). */
  explicit: boolean
  history: PrimaryChange[]
}

export async function getLeaderships(orgId: string, userId: string): Promise<Leadership[]> {
  const sb = createAdminClient()
  const [{ data: sl }, { data: ml }] = await Promise.all([
    sb.from('school_leaders').select('school_id, schools(name)').eq('organization_id', orgId).eq('user_id', userId),
    sb.from('ministry_leaders').select('ministry_id, ministries(name)').eq('organization_id', orgId).eq('user_id', userId),
  ])
  return [
    ...((sl ?? []) as unknown as { school_id: string; schools: { name: string } | null }[])
      .map(r => ({ type: 'school' as const, id: r.school_id, name: r.schools?.name ?? 'Escola' })),
    ...((ml ?? []) as unknown as { ministry_id: string; ministries: { name: string } | null }[])
      .map(r => ({ type: 'ministry' as const, id: r.ministry_id, name: r.ministries?.name ?? 'Ministério' })),
  ].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export async function getPrimaryLeadership(orgId: string, userId: string, historyLimit = 5): Promise<PrimaryLeadershipInfo> {
  const sb = createAdminClient()
  const [leaderships, { data: orgUser }, { data: changes }] = await Promise.all([
    getLeaderships(orgId, userId),
    sb.from('organization_users').select('primary_leadership_type, primary_leadership_id')
      .eq('organization_id', orgId).eq('user_id', userId).maybeSingle(),
    sb.from('leadership_primary_changes').select('id, unit_name, changed_by, changed_by_name, changed_by_role, created_at')
      .eq('organization_id', orgId).eq('user_id', userId).order('created_at', { ascending: false }).limit(historyLimit),
  ])
  const marked = leaderships.find(l => l.type === orgUser?.primary_leadership_type && l.id === orgUser?.primary_leadership_id) ?? null
  return {
    leaderships,
    primary: marked ?? (leaderships.length === 1 ? leaderships[0] : null),
    explicit: !!marked,
    history: ((changes ?? []) as { id: string; unit_name: string; changed_by: string | null; changed_by_name: string | null; changed_by_role: string | null; created_at: string }[])
      .map(c => ({
        id: c.id, unitName: c.unit_name, changedByName: c.changed_by_name, changedByRole: c.changed_by_role,
        bySelf: c.changed_by === userId, createdAt: c.created_at,
      })),
  }
}
