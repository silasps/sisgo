import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { Header } from '@/components/layout/Header'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { IntegerField } from '@/components/ui/IntegerField'
import { EventLinkFields } from '@/components/events/EventLinkFields'
import { ReceiveOverrideField } from '@/components/finance/ReceiveOverrideField'
import { asReceiver } from '@/lib/finance/receiving'
import { requirePaymentManager } from '../../configuracoes/pagamentos-inscricoes/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { canCreateEvent, eventLinkOptions, type EventLinkValue } from '@/lib/events/eventOwnership'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ ministerio?: string; escola?: string; turma?: string; erro?: string }>
}

const inputCls = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400'

async function loadCtx(slug: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  return { supabase, db, user, orgId: org.id, ctx: { userId: user.id, orgId: org.id, role, preview } }
}

// Novo evento: cria o evento e a primeira edição (data, local, vagas) de
// uma vez e já abre o evento — antes era Escolas → nova escola tipo evento →
// aba Edições → nova edição. Evento pode ser do ministério, da base, ou
// ligado a uma escola/turma (lib/events/eventOwnership.ts).
export default async function NovoEventoPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { ministerio, escola, turma, erro } = await searchParams
  const { supabase, db, ctx } = await loadCtx(slug)
  if (!(await canCreateEvent(supabase, ctx))) redirect(`/${slug}/eventos?todos=1`)

  const [options, managesPayments] = await Promise.all([eventLinkOptions(db, ctx), requirePaymentManager(slug)])
  // Chegou de "Criar evento" num ministério, escola ou turma: já vem marcado.
  const preset: EventLinkValue = {
    ministryId: options.ministries.some(m => m.id === ministerio) ? ministerio! : null,
    schoolId: options.schools.find(s => s.id === escola || s.classes.some(c => c.id === turma))?.id ?? null,
    classId: options.schools.some(s => s.classes.some(c => c.id === turma)) ? turma! : null,
  }

  async function criarEvento(formData: FormData) {
    'use server'
    const { parseEventLink, eventLinkColumns } = await import('@/lib/events/eventOwnership')
    const { DEFAULT_EVENT_FORM } = await import('@/lib/school/eventForm')
    const { getDefaultTemplateForType } = await import('@/lib/school/formConfig')
    const { ensureSchoolSlug } = await import('@/lib/school/schoolSlug')
    const { triggerSiteRevalidation } = await import('@/lib/revalidate-webhook')

    const a = await loadCtx(slug)
    if (!(await canCreateEvent(a.supabase, a.ctx))) redirect(`/${slug}/eventos?todos=1`)
    const back = (msg: string): never => redirect(`/${slug}/eventos/novo?erro=${encodeURIComponent(msg)}`)

    const name = String(formData.get('name') ?? '').trim()
    if (!name) back('Dê um nome ao evento.')
    const startsAt = String(formData.get('starts_at') ?? '') || null
    const endsAt = String(formData.get('ends_at') ?? '') || startsAt
    if (startsAt && endsAt && endsAt < startsAt) back('A data de fim não pode ser antes do início.')
    const maxRaw = String(formData.get('max_students') ?? '').replace(/\D/g, '')

    const link = parseEventLink(formData, await eventLinkOptions(a.db, a.ctx))
    // O evento já nasce no formulário por blocos (lib/school/eventForm.ts).
    const template = await getDefaultTemplateForType(a.db, a.orgId, 'evento')
    const baseConfig = template?.form_config ?? { hidden_fields: [] }
    const { data: event, error } = await a.db.from('schools').insert({
      organization_id: a.orgId,
      name,
      school_type: 'evento',
      type_name: 'Evento',
      subtitle: String(formData.get('subtitle') ?? '').trim() || null,
      form_config: { ...baseConfig, event_form: baseConfig.event_form ?? DEFAULT_EVENT_FORM },
      active: true,
      created_by: a.user.id,
      ...eventLinkColumns(link),
      receive_override: await requirePaymentManager(slug) ? asReceiver(formData.get('receive_override')) : null,
    }).select('id').single()
    if (error || !event) {
      console.error('criarEvento', error)
      back('Não foi possível criar o evento. Tente de novo.')
    }
    await ensureSchoolSlug({ schoolId: event!.id, organizationId: a.orgId, orgPathSlug: slug, name, currentSlug: null })

    const { data: edition, error: classError } = await a.db.from('school_classes').insert({
      school_id: event!.id,
      name,
      year: startsAt ? Number(startsAt.slice(0, 4)) : null,
      starts_at: startsAt,
      ends_at: endsAt,
      location: String(formData.get('location') ?? '').trim() || null,
      max_students: maxRaw ? Number(maxRaw) : null,
      active: true,
      registrations_open: false,
      form_config: { hidden_fields: baseConfig.hidden_fields ?? [] },
      form_config_confirmed: false,
    }).select('id').single()
    if (classError || !edition) {
      console.error('criarEvento edição', classError)
      redirect(`/${slug}/escolas/${event!.id}/turmas?erro=${encodeURIComponent('Evento criado, mas a edição não. Crie a edição aqui.')}`)
    }
    await triggerSiteRevalidation(a.orgId, 'events')
    redirect(`/${slug}/eventos/${edition!.id}/configurar?flash_success=${encodeURIComponent('Evento criado. Confira os dados, monte o formulário e abra as inscrições quando quiser.')}`)
  }

  return (
    <>
      <Header title="Novo evento" trail={[{ label: 'Eventos', href: `/${slug}/eventos?todos=1` }]} />
      <main className="p-4 md:p-6">
        <form action={criarEvento} className="bg-white rounded-xl border border-gray-200 p-6 max-w-lg mx-auto space-y-5">
          <p className="text-sm text-gray-500">
            O básico para começar. Depois você monta o formulário de inscrição, valores e hospedagem, e abre as inscrições quando quiser.
          </p>
          {erro && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}

          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-gray-900">O evento</legend>
            <div>
              <label htmlFor="ev-name" className="block text-xs font-medium text-gray-500 mb-1">Nome do evento *</label>
              <input id="ev-name" name="name" required placeholder="Ex: Conferência de Missões 2027" className={inputCls} />
            </div>
            <div>
              <label htmlFor="ev-subtitle" className="block text-xs font-medium text-gray-500 mb-1">Descrição rápida</label>
              <input id="ev-subtitle" name="subtitle" placeholder="Uma frase que resume o evento" className={inputCls} />
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-gray-900">Quando e onde</legend>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ev-start" className="block text-xs font-medium text-gray-500 mb-1">Começa em</label>
                <input id="ev-start" type="date" name="starts_at" className={inputCls} />
              </div>
              <div>
                <label htmlFor="ev-end" className="block text-xs font-medium text-gray-500 mb-1">Termina em</label>
                <input id="ev-end" type="date" name="ends_at" className={inputCls} />
              </div>
            </div>
            <div>
              <label htmlFor="ev-location" className="block text-xs font-medium text-gray-500 mb-1">Local</label>
              <input id="ev-location" name="location" placeholder="Ex: Base de Almirante Tamandaré" className={inputCls} />
            </div>
            <IntegerField label="Vagas" name="max_students" placeholder="Sem limite" />
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-gray-900">Organização</legend>
            <EventLinkFields options={options} value={preset} />
            {managesPayments && <ReceiveOverrideField id="ev-receiver" hint="Só vale se o evento for de um ministério ou estiver ligado a uma escola. O padrão de cada um fica em Financeiro, Repasses." />}
          </fieldset>

          <div className="flex justify-end gap-3 pt-2">
            <Link href={`/${slug}/eventos?todos=1`} className="px-5 py-2 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">
              Cancelar
            </Link>
            <SubmitButton pendingText="Criando…" className="px-5 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg">
              Criar evento
            </SubmitButton>
          </div>
        </form>
      </main>
    </>
  )
}
