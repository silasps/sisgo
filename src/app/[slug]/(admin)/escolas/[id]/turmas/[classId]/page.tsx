import { requireClassAccess } from '@/lib/auth/page-access'
import { redirect } from 'next/navigation'
import { isEventSchool } from '@/lib/events/eventArea'
import { TurmaEditor } from './TurmaEditor'

type Props = {
  params: Promise<{ slug: string; id: string; classId: string }>
  searchParams: Promise<{ checkin_msg?: string; checkin_err?: string }>
}

export default async function EditarTurmaPage({ params, searchParams }: Props) {
  const { slug, id, classId } = await params
  await requireClassAccess(slug, id, classId)
  const sp = await searchParams
  // Evento é área própria: configurar a edição fica em /eventos.
  if (await isEventSchool(id)) {
    const qs = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === 'string')).toString()
    redirect(`/${slug}/eventos/${classId}/configurar${qs ? `?${qs}` : ''}`)
  }
  return <TurmaEditor slug={slug} id={id} classId={classId} checkin_msg={sp.checkin_msg} checkin_err={sp.checkin_err} />
}
