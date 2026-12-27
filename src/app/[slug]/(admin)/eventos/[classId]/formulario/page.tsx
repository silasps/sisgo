import { notFound } from 'next/navigation'
import { loadEventArea } from '@/lib/events/eventArea'
import { EventFormEditor } from '../../../escolas/[id]/formulario-evento/EventFormEditor'

type Props = { params: Promise<{ slug: string; classId: string }>; searchParams: Promise<{ saved?: string }> }

// Formulário de inscrição do evento (blocos, valores por idade, pacotes) —
// vale para todas as edições do evento.
export default async function EventoFormularioPage({ params, searchParams }: Props) {
  const { slug, classId } = await params
  const { saved } = await searchParams
  const area = await loadEventArea(slug, classId)
  if (!area.canConfigure) notFound()
  return <EventFormEditor slug={slug} id={area.schoolId} saved={saved} eventClassId={classId} />
}
