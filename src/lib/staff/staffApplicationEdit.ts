import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { getRolePreview } from '@/lib/role-preview'
import { canEditStaffApplicationData } from '@/lib/auth/permissions'

// Só DH (e superadmin) corrige os dados do formulário de obreiro — ver
// STAFF_APPLICATION_EDIT_ROLES. Usa o papel em pré-visualização quando houver,
// pra "ver como líder" mostrar exatamente o que o líder pode fazer.
export async function assertCanEditStaffApplicationData(organizationId: string): Promise<string> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('unauthorized')

  const { data: orgUsers } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)
  const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const role = memberships.find(m => m.roles?.name === 'superadmin')?.roles?.name
    ?? memberships.find(m => m.organization_id === organizationId)?.roles?.name
    ?? ''
  const preview = await getRolePreview(role)
  if (!canEditStaffApplicationData(preview?.role ?? role)) throw new Error('forbidden')
  return user.id
}

// Grava campos no form_data de uma candidatura de obreiro: cada campo vai
// para a seção (s1, s2…) onde ele já está gravado — dado antigo às vezes está
// em outra seção — e, se ainda não existir, para a seção indicada.
// Correção não desfaz decisão: só volta pra 'em_analise' se ainda estiver
// em andamento.
export async function saveStaffApplicationFields(params: {
  organizationId: string
  applicationId: string
  userId: string
  updates: Record<string, Record<string, string>>
}): Promise<{ error?: string }> {
  const db = createAdminClient()
  const { data: current } = await db
    .from('staff_applications')
    .select('form_data, status')
    .eq('id', params.applicationId)
    .eq('organization_id', params.organizationId)
    .maybeSingle()
  if (!current) return { error: 'Inscrição não encontrada.' }

  const merged: Record<string, unknown> = { ...((current.form_data as Record<string, unknown>) ?? {}) }
  const sectionOf = (key: string, fallback: string) => {
    const own = merged[fallback] as Record<string, unknown> | undefined
    if (own && key in own) return fallback
    const other = Object.keys(merged).find(s => /^s\d+$/.test(s) && key in ((merged[s] as Record<string, unknown>) ?? {}))
    return other ?? fallback
  }
  for (const [section, fields] of Object.entries(params.updates)) {
    for (const [key, value] of Object.entries(fields)) {
      const target = sectionOf(key, section)
      merged[target] = { ...((merged[target] as Record<string, unknown>) ?? {}), [key]: value }
    }
  }

  const statusPatch = ['enviado', 'em_analise'].includes(current.status as string) ? { status: 'em_analise' } : {}
  const { error } = await db
    .from('staff_applications')
    .update({ form_data: merged, edited_by: params.userId, edited_at: new Date().toISOString(), ...statusPatch })
    .eq('id', params.applicationId)
  if (error) return { error: 'Não foi possível salvar. Tente novamente.' }
  return {}
}
