'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { revalidatePath } from 'next/cache'
import { getPreInscricaoScope } from '@/lib/school/preInscricaoScope'

// `destino` vem do seletor do modal: "turma:<classId>" ou "escola:<schoolId>"
// (escola sem turma definida). Antes, sem turma escolhida, a pré-inscrição
// caía na "primeira escola" que o banco devolvesse — sem ordem nenhuma. Com
// a turma da DTS inativa, o líder da DTS cadastrava candidatos que iam parar
// no Seminário de Hospitalidade, sumiam da lista dele e apareciam pra
// liderança do Seminário. Agora a escola é obrigatória, explícita e
// conferida contra o escopo de quem cadastra.
export async function criarPreInscricaoManual(orgId: string, slug: string, formData: FormData): Promise<{ error?: string }> {
  const scope = await getPreInscricaoScope(orgId)
  if (!scope) return { error: 'Sessão expirada. Entre de novo.' }

  const db = createAdminClient()
  const destino = (formData.get('destino') as string | null) ?? ''
  const [kind, destId] = destino.split(':')

  let schoolId: string | null = null
  let classId: string | null = null
  if (kind === 'turma' && destId) {
    const { data: cls } = await db.from('school_classes').select('id, school_id').eq('id', destId).maybeSingle()
    schoolId = cls?.school_id ?? null
    classId = cls?.id ?? null
  } else if (kind === 'escola' && destId) {
    schoolId = destId
  }

  if (!schoolId) return { error: 'Escolha a escola ou turma do candidato.' }
  // scope.schools já vem filtrado pela organização e pelos tipos que recebem
  // inscrição — vale como validação do destino também.
  if (!scope.schools.some(s => s.id === schoolId)) {
    return { error: 'Você não tem permissão para cadastrar candidatos nessa escola.' }
  }

  const fullName = (formData.get('full_name') as string | null)?.trim()
  if (!fullName) return { error: 'Informe o nome do candidato.' }

  const { error } = await db.from('school_interest_forms').insert({
    organization_id: orgId,
    school_id: schoolId,
    class_id: classId,
    full_name: fullName,
    email: (formData.get('email') as string)?.trim() || null,
    phone: (formData.get('phone') as string)?.trim() || null,
    message: (formData.get('message') as string)?.trim() || null,
    status: 'pendente',
    created_by: scope.userId,
  })
  if (error) return { error: 'Não foi possível criar a pré-inscrição.' }

  revalidatePath(`/${slug}/inscricoes`)
  revalidatePath(`/${slug}/pessoas`)
  return {}
}

// Contagem barata das tabelas que alimentam a lista de inscrições —
// usada pelo polling do cliente pra detectar novos registros (ex.:
// pré-inscrição pública enviada enquanto o admin está com a página
// aberta) sem precisar reconsultar tudo a cada verificação.
export async function checkInscricoesUpdates(orgId: string): Promise<number> {
  const db = createAdminClient()
  const [interest, students, staffInterest, staffApps] = await Promise.all([
    db.from('school_interest_forms').select('id', { count: 'exact', head: true }).eq('organization_id', orgId),
    db.from('student_applications').select('id', { count: 'exact', head: true }).eq('organization_id', orgId),
    db.from('staff_interest_forms').select('id', { count: 'exact', head: true }).eq('organization_id', orgId),
    db.from('staff_applications').select('id', { count: 'exact', head: true }).eq('organization_id', orgId),
  ])
  return (interest.count ?? 0) + (students.count ?? 0) + (staffInterest.count ?? 0) + (staffApps.count ?? 0)
}

// Quem cadastra pré-inscrição de obreiro à mão: o mesmo público dos botões —
// gestão/DH em /inscricoes ("+ Obreiro") e quem vê "+ Nova pessoa" em
// /pessoas. Líder de escola/ministério fica de fora: não usa pré-inscrição,
// convida direto com o formulário definitivo.
const PRE_INSCRICAO_OBREIRO_ROLES = ['superadmin', 'admin_base', 'lider_base', 'dh', 'secretaria', 'obreiro_ministerio', 'obreiro_eted']

export async function criarPreInscricaoObreiroManual(orgId: string, slug: string, formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return
  const { role } = await getCurrentOrganizationRole(supabase, user.id, orgId)
  if (!PRE_INSCRICAO_OBREIRO_ROLES.includes(role)) return

  const db = createAdminClient()

  const destination = (formData.get('destination') as string) || ''
  const [destType, destId] = destination.includes(':') ? destination.split(':') : [null, null]
  // Destino tem que ser desta base (o id vem do cliente).
  if (destType && destId) {
    const { count } = await db.from(destType === 'ministry' ? 'ministries' : 'schools')
      .select('id', { count: 'exact', head: true }).eq('id', destId).eq('organization_id', orgId)
    if (!count) return
  }

  await db.from('staff_interest_forms').insert({
    organization_id: orgId,
    ministry_id: destType === 'ministry' ? destId : null,
    school_id: destType === 'school' ? destId : null,
    full_name: (formData.get('full_name') as string).trim(),
    email: (formData.get('email') as string)?.trim() || '',
    phone: (formData.get('phone') as string)?.trim() || null,
    message: (formData.get('message') as string)?.trim() || null,
    status: 'pendente',
  })

  revalidatePath(`/${slug}/inscricoes`)
  revalidatePath(`/${slug}/pessoas`)
}
