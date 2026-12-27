import { notFound, redirect } from 'next/navigation'
import { latestEditionId } from '@/lib/events/eventArea'

type Props = { params: Promise<{ slug: string; id: string }> }

// O formulário do evento mora na área do evento (/eventos/[classId]/formulario);
// este endereço antigo leva para a edição mais recente.
export default async function FormularioEventoConfigPage({ params }: Props) {
  const { slug, id } = await params
  const classId = await latestEditionId(id)
  if (!classId) notFound()
  redirect(`/${slug}/eventos/${classId}/formulario`)
}
