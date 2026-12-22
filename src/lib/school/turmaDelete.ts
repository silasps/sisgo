import type { createAdminClient } from '@/lib/supabase/admin'

type AdminClient = ReturnType<typeof createAdminClient>

// Motivo pelo qual a turma não pode ser excluída (null = pode). Turma com
// aluno, inscrição enviada ou pré-inscrição não sai: o caminho é desativar
// (olhinho na lista). Rascunhos (link aberto e não enviado) não bloqueiam.
export async function turmaDeleteBlockReason(sb: AdminClient, classId: string): Promise<string | null> {
  const [{ count: students }, { count: applications }, { count: interest }] = await Promise.all([
    sb.from('class_students').select('id', { count: 'exact', head: true }).eq('class_id', classId),
    sb.from('school_applications').select('id', { count: 'exact', head: true }).eq('class_id', classId).neq('status', 'rascunho'),
    sb.from('school_interest_forms').select('id', { count: 'exact', head: true }).eq('class_id', classId),
  ])
  if (students) return `A turma tem ${students} ${students === 1 ? 'pessoa matriculada' : 'pessoas matriculadas'}.`
  if (applications) return `A turma tem ${applications} ${applications === 1 ? 'inscrição enviada' : 'inscrições enviadas'}.`
  if (interest) return `A turma tem ${interest} ${interest === 1 ? 'pré-inscrição' : 'pré-inscrições'}.`
  return null
}

export function sameTurmaName(typed: string, actual: string): boolean {
  const norm = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
  return norm(typed) === norm(actual)
}
