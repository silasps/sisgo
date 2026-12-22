import { createAdminClient } from '@/lib/supabase/admin'
import { enrollStudent } from '@/lib/students/enrollStudent'

// Inscrição de família do formulário de evento: ao aceitar o responsável com
// "aceitar também os familiares", cada familiar (school_applications com o
// mesmo group_id) é matriculado na turma e a pré-inscrição dele vira
// "convertido" — igual a aceitar um por um em Inscrições. Pula quem já foi
// aceito/recusado. Devolve os nomes aceitos.
export async function approveFamilyMembers(params: {
  organizationId: string
  classId: string
  responsibleApplicationId: string
  acceptedBy: string | null
}): Promise<{ names: string[]; applicationIds: string[] }> {
  const db = createAdminClient()
  const { data: resp } = await db.from('school_applications')
    .select('id, group_role').eq('id', params.responsibleApplicationId).eq('organization_id', params.organizationId).maybeSingle()
  if (resp?.group_role !== 'responsavel') return { names: [], applicationIds: [] }

  const { data: members } = await db.from('school_applications')
    .select('id, person_id, school_interest_forms(id, status, person_id, full_name)')
    .eq('group_id', resp.id)
    .neq('id', resp.id)
  const now = new Date().toISOString()
  const names: string[] = []
  const applicationIds: string[] = []
  for (const m of (members ?? []) as unknown as { id: string; person_id: string | null; school_interest_forms: { id: string; status: string; person_id: string | null; full_name: string } | null }[]) {
    const interest = m.school_interest_forms
    if (!interest || ['convertido', 'descartado', 'excluido'].includes(interest.status)) continue
    const personId = m.person_id ?? interest.person_id
    if (!personId) continue
    await enrollStudent({ organizationId: params.organizationId, personId, classId: params.classId, acceptedBy: params.acceptedBy })
    await db.from('school_interest_forms')
      .update({ status: 'convertido', responded_at: now, reviewed_at: now, reviewed_by: params.acceptedBy, class_id: params.classId })
      .eq('id', interest.id)
    names.push(interest.full_name)
    applicationIds.push(m.id)
  }
  return { names, applicationIds }
}

// Recusa/exclusão do responsável com "também os familiares": mesma decisão
// nas pré-inscrições de cada familiar ainda em aberto.
export async function refuseFamilyMembers(params: {
  organizationId: string
  responsibleInterestFormId: string
  status: string
  reason: string
  reviewedBy: string | null
}): Promise<string[]> {
  const db = createAdminClient()
  const { data: resp } = await db.from('school_applications')
    .select('id').eq('interest_form_id', params.responsibleInterestFormId).eq('group_role', 'responsavel').maybeSingle()
  if (!resp) return []
  const { data: rows } = await db.from('school_applications')
    .select('id, interest_form_id, form_data').eq('group_id', resp.id).neq('id', resp.id)
  // Quem tinha inscrição própria e foi vinculado à família não cai junto:
  // volta a ser inscrição individual, com o pagamento e o ingresso dele.
  const members: { id: string; interest_form_id: string | null }[] = []
  for (const row of rows ?? []) {
    if ((row.form_data as { ev?: { membro?: { vinculada?: unknown } } } | null)?.ev?.membro?.vinculada) {
      const { unlinkFamilyMember } = await import('@/lib/events/familyLink')
      await unlinkFamilyMember(db, row.id, { responsibleGone: true })
    } else {
      members.push(row)
    }
  }
  const interestIds = members.map(m => m.interest_form_id).filter((x): x is string => !!x)
  if (!interestIds.length) return members.map(m => m.id)
  const now = new Date().toISOString()
  await db.from('school_interest_forms')
    .update({ status: params.status, refusal_reason: params.reason, responded_at: now, reviewed_at: now, reviewed_by: params.reviewedBy })
    .in('id', interestIds)
    .eq('organization_id', params.organizationId)
    .not('status', 'in', '(convertido,descartado,excluido)')
  return members.map(m => m.id)
}
