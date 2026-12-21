import { createClient } from '@/lib/supabase/server'
import { Header } from '@/components/layout/Header'
import { redirect } from 'next/navigation'
import { AccountSettingsForm } from './AccountSettingsForm'
import { createAdminClient } from '@/lib/supabase/admin'
import { getOpenTerminationForPerson } from '@/lib/staff/termination'
import { MeuDesligamentoSection } from '@/components/staff/termination/MeuDesligamentoSection'
import { MeuVinculoCard } from '@/components/staff/termination/MeuVinculoCard'
import { getOpenLeave } from '@/lib/staff/leave'
import { getPrimaryLeadership } from '@/lib/units/primaryLeadership'
import { PrimaryLeadershipPicker } from '@/components/units/PrimaryLeadershipPicker'

type Props = { params: Promise<{ slug: string }> }

export default async function ContaPage({ params }: Props) {
  const { slug } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: identitiesData } = await supabase.auth.getUserIdentities()
  const identities = (identitiesData?.identities ?? []).map(i => ({
    id: i.identity_id,
    provider: i.provider,
    email: typeof i.identity_data?.email === 'string' ? i.identity_data.email : null,
  }))

  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>
  const displayName = [metadata.full_name, metadata.name, metadata.fullName, metadata.display_name]
    .find((v): v is string => typeof v === 'string' && v.trim().length > 0) ?? ''
  const avatarUrl = typeof metadata.avatar_url === 'string' && metadata.avatar_url.trim().length > 0
    ? metadata.avatar_url
    : null

  // Obreiro ativo nesta base: pode pedir desligamento / acompanhar o pedido.
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  const { data: staff } = org
    ? await db.from('staff_profiles').select('person_id').eq('organization_id', org.id).eq('user_id', user.id).eq('active', true).limit(1).maybeSingle()
    : { data: null }
  const terminationRequest = org && staff ? await getOpenTerminationForPerson(org.id, staff.person_id) : null
  // Afastamento ou desligamento temporário em curso (no temporário o perfil
  // fica inativo — por isso busca o perfil sem filtrar por ativo).
  const { data: anyStaff } = org && !staff
    ? await db.from('staff_profiles').select('person_id').eq('organization_id', org.id).eq('user_id', user.id).limit(1).maybeSingle()
    : { data: staff }
  const leave = org && anyStaff ? await getOpenLeave(org.id, anyStaff.person_id) : null
  // Quem lidera mais de um ministério/escola marca a liderança principal.
  const primaryLeadership = org ? await getPrimaryLeadership(org.id, user.id) : null

  return (
    <>
      <Header title="Minha conta" backHref={`/${slug}/dashboard`} />
      <main className="p-4 md:p-6 space-y-8 max-w-2xl mx-auto">
        <AccountSettingsForm
          slug={slug}
          userId={user.id}
          email={user.email ?? ''}
          name={displayName}
          avatarUrl={avatarUrl}
          identities={identities}
        />
        {org && primaryLeadership && primaryLeadership.leaderships.length > 1 && (
          <PrimaryLeadershipPicker orgId={org.id} slug={slug} targetUserId={user.id} info={primaryLeadership} self firstName={displayName.split(' ')[0]} />
        )}
        {leave
          ? <MeuVinculoCard leave={leave} />
          : org && staff && <MeuDesligamentoSection orgId={org.id} slug={slug} request={terminationRequest} />}
      </main>
    </>
  )
}
