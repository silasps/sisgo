import { loadEventArea } from '@/lib/events/eventArea'
import { TurmaParticipantes } from '../../../escolas/[id]/turmas/[classId]/alunos/TurmaParticipantes'

type Props = { params: Promise<{ slug: string; classId: string }> }

// Participantes do evento: a mesma lista da turma, dentro da área do evento.
export default async function EventoParticipantesPage({ params }: Props) {
  const { slug, classId } = await params
  const area = await loadEventArea(slug, classId)
  return <TurmaParticipantes slug={slug} id={area.schoolId} classId={classId} />
}
