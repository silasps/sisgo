import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { ClipboardList, Plus, QrCode, Settings2, Users } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { getMySchools } from '@/lib/auth/unit-access'
import { eventLinks, listHubEvents } from '@/lib/events/eventHub'
import { canCreateEvent, eventLinkLabels } from '@/lib/events/eventOwnership'
import { eventDatesLabel } from '@/lib/events/tickets'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ todos?: string }>
}

// Atalhos de cada evento num lugar só (ver lib/events/eventHub.ts). Com um
// evento só, abre direto o painel dele (ou o leitor, para o credenciador);
// "?todos=1" mostra a lista mesmo assim.
export default async function EventosPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { todos } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) notFound()
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const ctx = { userId: user.id, orgId: org.id, role, preview }
  const isManagement = isManagementRole(role)
  const [events, mySchools, canCreate] = await Promise.all([
    listHubEvents(db, ctx),
    isManagement ? Promise.resolve(null) : getMySchools(ctx),
    canCreateEvent(supabase, ctx),
  ])

  // Todos os eventos cadastrados (inclusive sem edição marcada ou já
  // passados): evento é área própria e não aparece mais em Escolas, então
  // é daqui que se chega a ele.
  let unitsQuery = db.from('schools').select('id, name, active, event_ministry_id, event_school_id, event_class_id, school_classes(id, starts_at, active)')
    .eq('organization_id', org.id).eq('school_type', 'evento').order('name')
  if (mySchools) unitsQuery = unitsQuery.in('id', mySchools.map(s => s.id).concat('00000000-0000-0000-0000-000000000000'))
  const { data: unitRows } = await unitsQuery
  const units = ((unitRows ?? []) as unknown as {
    id: string; name: string; active: boolean
    event_ministry_id: string | null; event_school_id: string | null; event_class_id: string | null
    school_classes: { id: string; starts_at: string | null; active: boolean }[]
  }[])
  // "Organizado por … · Ligado a …" de cada evento (lib/events/eventOwnership.ts).
  const linkLabels = await eventLinkLabels(db, units)
  // Evento cadastrado abre a edição mais recente (ativa primeiro); sem edição, a tela de criar uma.
  const unitHref = (u: (typeof units)[number]) => {
    const latest = [...u.school_classes].sort((a, b) => Number(b.active) - Number(a.active) || (b.starts_at ?? '').localeCompare(a.starts_at ?? ''))[0]
    return latest ? `/${slug}/eventos/${latest.id}` : `/${slug}/escolas/${u.id}/turmas`
  }

  if (events.length === 1 && todos !== '1') {
    const links = eventLinks(slug, events[0])
    redirect(events[0].canManage ? links.painel : links.checkin)
  }

  // Inscrições enviadas e rascunhos começados de cada evento, para o resumo do cartão.
  const managedIds = events.filter(e => e.canManage).map(e => e.id)
  const { data: appRows } = managedIds.length
    ? await db.from('school_applications')
      .select('class_id, status, group_role, nome:form_data->s1->>nome, school_interest_forms(status)')
      .in('class_id', managedIds)
    : { data: [] }
  const counts = new Map<string, { enviadas: number; preenchendo: number }>()
  for (const r of (appRows ?? []) as unknown as { class_id: string; status: string; group_role: string | null; nome: string | null; school_interest_forms: { status: string } | null }[]) {
    const c = counts.get(r.class_id) ?? { enviadas: 0, preenchendo: 0 }
    const discarded = ['descartado', 'excluido'].includes(r.school_interest_forms?.status ?? '')
    if (r.status === 'rascunho') { if ((r.nome ?? '').trim()) c.preenchendo++ }
    else if (!discarded && (!r.group_role || r.group_role === 'responsavel') && ['enviado', 'em_analise', 'aprovado'].includes(r.status)) c.enviadas++
    counts.set(r.class_id, c)
  }

  return (
    <main className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Eventos</h1>
          <p className="text-sm text-gray-500 mt-1">Tudo de cada evento a um clique: inscrições, check-in, participantes e configuração.</p>
        </div>
        {canCreate && (
          <Link href={`/${slug}/eventos/novo`} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600">
            <Plus className="size-4" /> Novo evento
          </Link>
        )}
      </div>
      {events.length > 0 && <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-400">Acontecendo e por vir</h2>}
      {events.length === 0 ? (
        <p className="text-sm text-gray-500 bg-white rounded-xl border border-gray-200 p-5">
          Nenhum evento acontecendo ou por vir que você acompanhe.
          {units.length > 0 && ' Os eventos cadastrados estão logo abaixo — abra um para marcar a próxima edição.'}
        </p>
      ) : (
        <ul className="space-y-3">
          {events.map(e => {
            const links = eventLinks(slug, e)
            const c = counts.get(e.id)
            return (
              <li key={e.id} className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900">{e.school_name === e.name ? e.name : `${e.school_name} — ${e.name}`}</p>
                    <p className="text-xs text-gray-500">{[eventDatesLabel(e.starts_at, e.ends_at), e.location].filter(Boolean).join(' · ') || 'Sem data definida'}</p>
                    {linkLabels.get(e.school_id) && <p className="text-xs text-gray-500">{linkLabels.get(e.school_id)}</p>}
                  </div>
                  {e.canManage && (
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${e.registrations_open ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                      {e.registrations_open ? 'Inscrições abertas' : 'Inscrições fechadas'}
                    </span>
                  )}
                </div>
                {e.canManage && c && (
                  <p className="text-sm text-gray-600">
                    <strong className="text-gray-900">{c.enviadas}</strong> {c.enviadas === 1 ? 'inscrição enviada' : 'inscrições enviadas'}
                    {c.preenchendo > 0 && <> · <strong className="text-gray-900">{c.preenchendo}</strong> preenchendo agora</>}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {e.canManage && (
                    <Link href={links.painel} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700">
                      <ClipboardList className="size-4" /> Inscrições
                    </Link>
                  )}
                  <Link href={links.checkin} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                    <QrCode className="size-4" /> Check-in
                  </Link>
                  {e.canManage && (<>
                    <Link href={links.participantes} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                      <Users className="size-4" /> Participantes
                    </Link>
                    <Link href={links.configurar} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                      <Settings2 className="size-4" /> Configurar
                    </Link>
                  </>)}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {units.length > 0 && (
        <section className="space-y-2 pt-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-400">Eventos cadastrados</h2>
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
            {units.map(u => {
              const editions = u.school_classes.length
              return (
                <li key={u.id}>
                  <Link href={unitHref(u)} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-gray-50">
                    <span className="min-w-0">
                      <span className="font-medium text-gray-900">{u.name}</span>
                      {!u.active && <span className="ml-2 rounded-full bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-500">Inativo</span>}
                      <span className="block text-xs text-gray-500">
                        {editions === 0 ? 'Nenhuma edição ainda' : editions === 1 ? '1 edição' : `${editions} edições`}
                        {linkLabels.get(u.id) && <> · {linkLabels.get(u.id)}</>}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-brand-600">Abrir →</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </main>
  )
}
