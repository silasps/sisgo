import { requireClassAccess } from '@/lib/auth/page-access'
import { redirect } from 'next/navigation'
import { isEventSchool } from '@/lib/events/eventArea'
import { TurmaParticipantes } from './TurmaParticipantes'

type Props = { params: Promise<{ slug: string; id: string; classId: string }> }

export default async function AlunosTurmaPage({ params }: Props) {
  const { slug, id, classId } = await params
  await requireClassAccess(slug, id, classId)
  // Evento é área própria: os participantes dele ficam em /eventos.
  if (await isEventSchool(id)) redirect(`/${slug}/eventos/${classId}/participantes`)
  return <TurmaParticipantes slug={slug} id={id} classId={classId} />
}
