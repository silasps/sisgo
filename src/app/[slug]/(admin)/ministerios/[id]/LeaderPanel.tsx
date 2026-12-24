import Link from '@/components/ui/PrefetchLink'
import { createAdminClient } from '@/lib/supabase/admin'

type Props = { slug: string; ministryId: string; orgId: string; canAssignLeader: boolean }

// Quem lidera o ministério, ao lado do mural. Definir, trocar ou tirar líder
// tem um lugar só (princípio 1): o bloco "Liderança" no topo do Quadro de
// Obreiros (components/units/UnitLeadershipCard) — aqui só o atalho.
export async function LeaderPanel({ slug, ministryId, orgId, canAssignLeader }: Props) {
  const sbAdmin = createAdminClient()
  const { data: leaderRows } = await sbAdmin
    .from('ministry_leaders')
    .select('user_id')
    .eq('ministry_id', ministryId)
  const leaderUserIds = (leaderRows ?? []).map(r => r.user_id as string)

  const { data: profiles } = leaderUserIds.length
    ? await sbAdmin.from('staff_profiles').select('user_id, people(full_name)')
      .eq('organization_id', orgId).in('user_id', leaderUserIds)
    : { data: [] }
  const nameByUser = new Map(((profiles ?? []) as unknown as Array<{ user_id: string; people: { full_name: string } | null }>)
    .map(p => [p.user_id, p.people?.full_name ?? null]))
  const leaders = leaderUserIds.map(userId => ({ userId, name: nameByUser.get(userId) ?? null }))

  return (
    <div className="hidden lg:block bg-white rounded-xl border border-gray-200 p-4">
      <h3 className="mb-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">Liderança</h3>
      {leaders.length > 0 ? (
        <ul className="space-y-1">
          {leaders.map(l => (
            <li key={l.userId} className="text-sm font-medium text-gray-900 truncate">{l.name ?? 'Líder sem cadastro de pessoa'}</li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-gray-500">Sem líder definido.</p>
      )}
      <Link href={`/${slug}/ministerios/${ministryId}/equipe#lideranca`}
        className="mt-2 inline-block text-xs font-medium text-brand-600 hover:underline">
        {canAssignLeader ? (leaders.length ? 'Trocar ou adicionar no Quadro de Obreiros →' : 'Definir no Quadro de Obreiros →') : 'Ver no Quadro de Obreiros →'}
      </Link>
    </div>
  )
}
