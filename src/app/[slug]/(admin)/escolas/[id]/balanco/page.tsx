import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { getSchoolLink } from '@/lib/auth/unit-access'
import { UnitReportPanel } from '@/components/annual-report/UnitReportPanel'

type Props = {
  params: Promise<{ slug: string; id: string }>
  searchParams: Promise<{ de?: string; ate?: string }>
}

// Balanço de fim de ano da escola: líder da escola preenche, gestão vê/edita.
export default async function EscolaBalancoPage({ params, searchParams }: Props) {
  const { slug, id } = await params
  const supabase = await createClient()
  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('organizations').select('id').eq('slug', slug).single(),
  ])
  if (!user || !org) notFound()
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const isLeader = (await getSchoolLink({ userId: user.id, orgId: org.id, role, preview }, id)) === 'lider'
  if (!isManagementRole(role) && !isLeader) notFound()

  const { data: escola } = await createAdminClient().from('schools').select('id, name').eq('id', id).eq('organization_id', org.id).maybeSingle()
  if (!escola) notFound()

  return (
    <main className="p-4 md:p-6 max-w-5xl w-full mx-auto">
      <UnitReportPanel slug={slug} orgId={org.id} unit={{ type: 'school', id: escola.id, name: escola.name }}
        canEdit={!preview || isLeader} searchParams={await searchParams} />
    </main>
  )
}
