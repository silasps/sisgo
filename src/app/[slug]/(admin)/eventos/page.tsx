import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { ClipboardList, QrCode, Settings2, Users } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { eventLinks, listHubEvents } from '@/lib/events/eventHub'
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
  const events = await listHubEvents(db, { userId: user.id, orgId: org.id, role, preview })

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
      <div>
        <h1 className="text-xl font-bold text-gray-900">Eventos</h1>
        <p className="text-sm text-gray-500 mt-1">Tudo de cada evento a um clique: inscrições, check-in, participantes e configuração.</p>
      </div>
      {events.length === 0 ? (
        <p className="text-sm text-gray-500 bg-white rounded-xl border border-gray-200 p-5">
          Nenhum evento acontecendo ou por vir que você acompanhe.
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
    </main>
  )
}
