'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canLeadSchool } from '@/lib/auth/unit-access'
import { triggerSiteRevalidation } from '@/lib/revalidate-webhook'
import { deleteTurma } from '../actions'

// Ações da aba Turmas da escola (antes ficavam dentro de Configurações).
// Quem lidera a escola ou a gestão cria; excluir continua só da gestão
// (deleteTurma confere de novo).

async function requireLeader(slug: string, schoolId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const db = createAdminClient()
  const [{ data: org }, { data: school }] = await Promise.all([
    db.from('organizations').select('id').eq('slug', slug).maybeSingle(),
    db.from('schools').select('id, organization_id, form_config').eq('id', schoolId).maybeSingle(),
  ])
  if (!org || !school || school.organization_id !== org.id) redirect(`/${slug}/escolas`)
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!(await canLeadSchool({ userId: user.id, orgId: org.id, role, preview }, schoolId))) redirect(`/${slug}/escolas/${schoolId}/turmas`)
  return { db, orgId: org.id, school }
}

export async function criarTurma(slug: string, schoolId: string, formData: FormData) {
  const { db, orgId, school } = await requireLeader(slug, schoolId)
  // A turma já nasce com o default atual da escola (não o modelo original,
  // caso a escola já tenha se desviado dele) — fica como pendência pra
  // alguém revisar/confirmar em Configurar formulário (ver
  // form_config_confirmed e o banner em turmas/[classId]/page.tsx).
  const schoolHiddenFields = (school.form_config as { hidden_fields?: string[] } | null)?.hidden_fields ?? []
  const { data: newClass, error } = await db.from('school_classes').insert({
    school_id: schoolId,
    name: formData.get('name') as string,
    year: formData.get('year') ? Number(formData.get('year')) : null,
    semester: formData.get('semester') ? Number(formData.get('semester')) : null,
    starts_at: (formData.get('starts_at') as string) || null,
    ends_at: (formData.get('ends_at') as string) || null,
    max_students: formData.get('max_students') ? Number(formData.get('max_students')) : null,
    active: true,
    form_config: { hidden_fields: schoolHiddenFields },
    form_config_confirmed: false,
  }).select('id').single()
  if (error || !newClass) redirect(`/${slug}/escolas/${schoolId}/turmas?erro=${encodeURIComponent('Não foi possível criar a turma.')}`)
  await triggerSiteRevalidation(orgId, 'events')
  redirect(`/${slug}/escolas/${schoolId}/turmas/${newClass.id}`)
}

export async function excluirTurma(slug: string, schoolId: string, formData: FormData) {
  const result = await deleteTurma(formData.get('class_id') as string, (formData.get('confirm_name') as string) ?? '')
  if (result.error) redirect(`/${slug}/escolas/${schoolId}/turmas?erro=${encodeURIComponent(result.error)}`)
  const { data: school } = await createAdminClient().from('schools').select('organization_id').eq('id', schoolId).maybeSingle()
  if (school) await triggerSiteRevalidation(school.organization_id, 'events')
  redirect(`/${slug}/escolas/${schoolId}/turmas`)
}

const PARTICIPANT_STATUSES = ['ativo', 'trancado', 'concluido', 'reprovado']

// Situação do participante na turma (ativo, trancado, concluído, reprovado),
// usada na aba Participantes da escola e na da turma. Confere que quem muda
// lidera a escola da turma.
export async function atualizarSituacaoParticipante(formData: FormData) {
  const { leadSchoolOfClass } = await import('@/lib/school/classAccess')
  const { revalidatePath } = await import('next/cache')
  const classStudentId = String(formData.get('class_student_id') ?? '')
  const status = String(formData.get('status') ?? '')
  const slug = String(formData.get('slug') ?? '')
  if (!classStudentId || !PARTICIPANT_STATUSES.includes(status)) return
  const db = createAdminClient()
  const { data: row } = await db.from('class_students').select('class_id').eq('id', classStudentId).maybeSingle()
  if (!row) return
  const schoolId = await leadSchoolOfClass(row.class_id)
  if (!schoolId) return
  await db.from('class_students').update({ status }).eq('id', classStudentId)
  revalidatePath(`/${slug}/escolas/${schoolId}/alunos`)
  revalidatePath(`/${slug}/escolas/${schoolId}/turmas/${row.class_id}/alunos`)
  revalidatePath(`/${slug}/eventos/${row.class_id}/participantes`)
}
