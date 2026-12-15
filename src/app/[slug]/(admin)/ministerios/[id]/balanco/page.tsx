import { notFound } from 'next/navigation'
import { isManagementRole } from '@/lib/auth/permissions'
import { UnitReportPanel } from '@/components/annual-report/UnitReportPanel'
import { getOrgAndUser, getWorkspaceRole, getWorkspaceMinistry, getWorkspaceMinistryLink } from '../_data'

type Props = {
  params: Promise<{ slug: string; id: string }>
  searchParams: Promise<{ de?: string; ate?: string }>
}

// Balanço de fim de ano do ministério: líder do ministério preenche, gestão vê/edita.
export default async function MinisterioBalancoPage({ params, searchParams }: Props) {
  const { slug, id } = await params
  const { user, orgId } = await getOrgAndUser(slug)
  if (!user || !orgId) notFound()
  const { role, preview } = await getWorkspaceRole(user.id, orgId)
  const link = await getWorkspaceMinistryLink(user.id, orgId, role, preview, id)
  if (!isManagementRole(role) && link !== 'lider') notFound()
  const ministry = await getWorkspaceMinistry(orgId, id)
  if (!ministry) notFound()

  return (
    <main className="p-4 md:p-6 max-w-5xl w-full mx-auto">
      <UnitReportPanel slug={slug} orgId={orgId} unit={{ type: 'ministry', id: ministry.id, name: ministry.name }}
        canEdit={!preview || link === 'lider'} searchParams={await searchParams} />
    </main>
  )
}
