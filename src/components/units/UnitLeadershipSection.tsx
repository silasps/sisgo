import { Suspense } from 'react'
import { getUnitLeaders, getLeaderCandidates, type LeadershipUnit } from '@/lib/units/leadership'
import { UnitLeadershipCard } from './UnitLeadershipCard'

// Carrega quem lidera e (para quem pode definir) a lista de pessoas, e mostra
// o bloco "Liderança" no topo da aba Equipe.
export async function UnitLeadershipSection(props: {
  orgId: string; slug: string; unit: LeadershipUnit; unitName: string; canAssign: boolean
}) {
  const leaders = await getUnitLeaders(props.orgId, props.unit)
  const candidates = props.canAssign ? await getLeaderCandidates(props.orgId, props.unit, leaders.map(l => l.userId)) : []
  return (
    <Suspense>
      <UnitLeadershipCard {...props} leaders={leaders} candidates={candidates} />
    </Suspense>
  )
}
