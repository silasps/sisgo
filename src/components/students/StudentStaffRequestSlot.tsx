import { createAdminClient } from '@/lib/supabase/admin'
import { getStudentPersonIds } from '@/lib/school-scope'
import { getStaffRequestWindow, getLatestStaffRequest, destinationLabels } from '@/lib/students/staffRequest'
import { StudentStaffRequestCard } from './StudentStaffRequestCard'

/**
 * Início do aluno: card "Quer servir na base?" quando a janela do pedido
 * está aberta (fim da fase teórica − 4 semanas, ou liberado pelo líder), ou
 * o andamento do pedido já feito. Fora disso não mostra nada.
 */
export async function StudentStaffRequestSlot({ slug, orgId, userId, email }: { slug: string; orgId: string; userId: string; email: string | null }) {
  if (!userId) return null
  const db = createAdminClient()
  const personIds = await getStudentPersonIds(db, orgId, userId, email)
  if (!personIds.length) return null

  const [win, request] = await Promise.all([
    getStaffRequestWindow(orgId, personIds),
    getLatestStaffRequest(orgId, personIds),
  ])
  if (!request && !win?.open) return null
  // Pedido já encaminhado de uma turma antiga não fica para sempre no Início.
  if (request && !win && request.status === 'encaminhado') return null

  let destinationLabel = ''
  if (request) destinationLabel = (await destinationLabels([request]))(request)

  let ministries: Array<{ value: string; label: string }> = []
  let schools: Array<{ value: string; label: string }> = []
  if (!request) {
    const [{ data: ms }, { data: ss }] = await Promise.all([
      db.from('ministries').select('id, name').eq('organization_id', orgId).eq('active', true).order('name'),
      db.from('schools').select('id, name, school_type').eq('organization_id', orgId).neq('school_type', 'evento').order('name'),
    ])
    ministries = ((ms ?? []) as Array<{ id: string; name: string }>).map(m => ({ value: `m:${m.id}`, label: m.name }))
    schools = ((ss ?? []) as Array<{ id: string; name: string }>).map(s => ({ value: `s:${s.id}`, label: s.name }))
  }

  return (
    <StudentStaffRequestCard
      slug={slug}
      schoolName={win?.schoolName ?? 'escola'}
      theoryEndsOn={win?.theoryEndsOn ?? null}
      request={request ? { id: request.id, status: request.status, destinationLabel } : null}
      ministries={ministries}
      schools={schools}
    />
  )
}
