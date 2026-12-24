import { createAdminClient } from '@/lib/supabase/admin'
import { notFound, redirect } from 'next/navigation'
import { isRegistrationOpen } from '@/lib/students/classCapacity'
import { isDirectEnrollmentType } from '@/lib/schools'
import { rememberedDraftToken } from '@/lib/school/draftCookie'

type Props = {
  params: Promise<{ slug: string; schoolSlug: string; classId: string }>
  searchParams: Promise<{ nova?: string }>
}

// Link único e reaproveitável por turma — só pra escolas tipo "seminario" ou
// "evento" (isDirectEnrollmentType). Cada visita cria uma school_applications
// nova (rascunho, sem interest_form_id) e manda a pessoa direto pro
// formulário completo — sem pré-inscrição prévia, diferente do fluxo normal
// de ETED. enviarFormulario() detecta a ausência de interest_form_id + esse
// tipo de escola e cria a pré-inscrição só na hora do envio, sem exigir
// aprovação manual prévia.
//
// Rascunho já começado neste aparelho (cookie de draftCookie.ts): volta pra
// ele em vez de criar outro — "?nova=1" ("Não é você?" no formulário) ignora.
export default async function MatriculaDiretaPage({ params, searchParams }: Props) {
  const { slug, schoolSlug, classId } = await params
  const { nova } = await searchParams
  const sb = createAdminClient()

  const { data: org } = await sb
    .from('organizations')
    .select('id')
    .eq('slug', slug)
    .eq('active', true)
    .single()
  if (!org) notFound()

  const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(schoolSlug)
  const schoolQuery = sb
    .from('schools')
    .select('id, school_type, is_public')
    .eq('organization_id', org.id)
    .eq('active', true)
  const { data: school } = await (isUUID
    ? schoolQuery.eq('id', schoolSlug).single()
    : schoolQuery.eq('slug', schoolSlug).single())
  // Evento: o link do formulário funciona sozinho, com ou sem página pública
  // (o organizador divulga só o link/QR se quiser). Seminário continua
  // exigindo a página pública ativa.
  if (!school || !isDirectEnrollmentType(school.school_type)) notFound()
  if (!school.is_public && school.school_type !== 'evento') notFound()

  const { data: turma } = await sb
    .from('school_classes')
    .select('id, registrations_open, registration_deadline')
    .eq('id', classId)
    .eq('school_id', school.id)
    .eq('active', true)
    .single()
  if (!turma || !isRegistrationOpen(turma)) notFound()

  const remembered = nova === '1' ? null : await rememberedDraftToken(classId)
  if (remembered) {
    const { data: draft } = await sb.from('school_applications')
      .select('token, status, class_id, organization_id, token_expires_at')
      .eq('token', remembered).maybeSingle()
    if (draft && draft.status === 'rascunho' && draft.class_id === classId && draft.organization_id === org.id
      && new Date(draft.token_expires_at) > new Date()) {
      redirect(`/${slug}/formulario/${draft.token}`)
    }
  }

  const { data: newApp, error } = await sb
    .from('school_applications')
    .insert({
      organization_id: org.id,
      school_id: school.id,
      class_id: classId,
      status: 'rascunho',
    })
    .select('token')
    .single()
  if (error || !newApp) notFound()

  redirect(`/${slug}/formulario/${newApp.token}`)
}
