import { createAdminClient } from '@/lib/supabase/admin'

// Inscrição (school_applications) que ainda pode ser editada pelo próprio
// candidato pelo link do formulário: rascunho, dentro do prazo do token e da
// organização do slug.
export async function getEditableSchoolApplication(token: string, slug: string) {
  const sb = createAdminClient()

  const { data: app } = await sb
    .from('school_applications')
    .select('id, organization_id, school_id, status, form_data, current_section, token_expires_at, class_id')
    .eq('token', token)
    .single()

  if (!app) return { error: 'Formulário não encontrado.' as string }
  if (app.status !== 'rascunho') return { error: 'Este formulário não pode mais ser editado.' as string }
  if (new Date(app.token_expires_at) < new Date()) return { error: 'Este link expirou.' as string }

  const { data: org } = await sb
    .from('organizations')
    .select('slug, active')
    .eq('id', app.organization_id)
    .single()

  if (!org?.active || org.slug !== slug) return { error: 'Formulário não encontrado.' as string }

  return { app, sb }
}
