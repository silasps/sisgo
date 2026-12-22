import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { notFound, redirect } from 'next/navigation'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { MANAGEMENT_ROLES } from '@/lib/auth/permissions'
import { getProcessesForPerson, type ProcessItem } from '@/lib/processes'
import { ProcessMoveTypeTag, ProcessStatusBadge, processPeriodText } from '@/components/processos/ProcessosCard'
import { getPersonTimeline, fmtTimelineDate, type TimelineEntry, type TimelineTone } from '@/lib/staff/movementHistory'
import { getCrossOrgPlacesForPerson } from '@/lib/people/crossOrgHistory'
import { CrossOrgHistoryCard } from '@/components/people/CrossOrgHistoryCard'
import Link from '@/components/ui/PrefetchLink'

type Props = { params: Promise<{ slug: string; personId: string }> }

const fmtDate = (v: string) => new Date(v).toLocaleDateString('pt-BR')

// Toda movimentação da pessoa entre escolas/ministérios: pedidos de obreiro
// (staff_loans) e transferências pedidas pelo líder atual (ministry_transfers)
// — ver lib/processes.ts.
function MoveItem({ item }: { item: ProcessItem }) {
  const period = processPeriodText(item)
  const done = item.status === 'aprovado' || item.status === 'efetivado'
  return (
    <div className="px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-gray-900">
          {item.from.name} <span className="text-gray-400">→</span> {item.to.name}
        </p>
        <ProcessStatusBadge item={item} className="shrink-0" />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <ProcessMoveTypeTag moveType={item.moveType} />
        <span className="text-xs text-gray-400">
          {item.kind === 'emprestimo' ? 'Pedido' : 'Enviado'} por {item.requesterName} em {fmtDate(item.createdAt)}
        </span>
      </div>
      {period && <p className="text-xs text-gray-500 mt-1">Período: {period}</p>}
      {item.role && <p className="text-xs text-gray-500 mt-1">Função no destino: {item.role}</p>}
      {item.reason && <p className="text-sm text-gray-600 mt-2">{item.reason}</p>}
      {item.leaderNotes && (
        <p className="text-xs text-gray-500 mt-2">
          <span className="font-medium text-gray-600">{item.kind === 'emprestimo' ? 'Nota do líder atual' : 'Nota do líder de destino'}:</span> {item.leaderNotes}
        </p>
      )}
      {item.dhNotes && (
        <p className="text-xs text-gray-500 mt-1"><span className="font-medium text-gray-600">Nota do DH:</span> {item.dhNotes}</p>
      )}
      {done && <p className="text-xs text-green-600 mt-1">Efetivado em {fmtDate(item.updatedAt)}</p>}
    </div>
  )
}

const DOT: Record<TimelineTone, string> = {
  green: 'bg-emerald-500', blue: 'bg-sky-500', violet: 'bg-violet-500', amber: 'bg-amber-500',
  orange: 'bg-orange-500', red: 'bg-red-500', gray: 'bg-gray-300',
}

function TimelineItem({ entry }: { entry: TimelineEntry }) {
  return (
    <li className="relative pl-6">
      <span className={`absolute left-0 top-1.5 size-2.5 rounded-full ring-4 ring-white ${DOT[entry.tone]}`} />
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm font-medium text-gray-900">
          {entry.href ? <Link href={entry.href} className="hover:underline">{entry.title}</Link> : entry.title}
        </p>
        <span className="text-xs text-gray-400">{fmtTimelineDate(entry.at)}</span>
      </div>
      {entry.detail && <p className="text-xs text-gray-500 mt-0.5">{entry.detail}</p>}
      {!!entry.children?.length && (
        <ul className="mt-1 space-y-0.5 text-xs text-gray-500">
          {entry.children.map((c, i) => <li key={i}>· {c.title}</li>)}
        </ul>
      )}
    </li>
  )
}

export default async function PessoaHistoricoPage({ params }: Props) {
  const { slug, personId } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: org } = await supabase.from('organizations').select('id').eq('slug', slug).single()
  if (!org) notFound()

  const { role } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!MANAGEMENT_ROLES.includes(role as never)) redirect(`/${slug}/pessoas/${personId}/carteirinha`)

  const db = createAdminClient()
  const { data: person } = await db.from('people').select('id').eq('id', personId).eq('organization_id', org.id).single()
  if (!person) notFound()

  const [moves, timeline, places] = await Promise.all([
    getProcessesForPerson(org.id, slug, personId),
    getPersonTimeline(org.id, slug, personId),
    getCrossOrgPlacesForPerson(org.id, personId),
  ])

  return (
    <main className="p-4 md:p-6 space-y-5 max-w-2xl mx-auto">
      <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
        <div className="border-b border-gray-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-gray-800">Linha do tempo</h2>
          <p className="text-xs text-gray-400 mt-0.5">Entrada, equipes, liderança, transferências, afastamentos e desligamentos nesta instituição.</p>
        </div>
        {timeline.length > 0 ? (
          <ol className="relative space-y-4 px-4 py-4 before:absolute before:left-[21px] before:top-5 before:bottom-5 before:w-px before:bg-gray-100">
            {timeline.map((e, i) => <TimelineItem key={`${e.at}-${i}`} entry={e} />)}
          </ol>
        ) : (
          <div className="p-10 text-center">
            <p className="text-gray-400 text-sm">Nenhum registro ainda.</p>
          </div>
        )}
      </section>

      <CrossOrgHistoryCard places={places} sameOrgPeople={[]} slug={slug} />

      <section className="rounded-xl border border-gray-200 bg-white overflow-hidden">
        <div className="border-b border-gray-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-gray-800">Movimentações entre ministérios e escolas</h2>
          <p className="text-xs text-gray-400 mt-0.5">Pedidos e transferências, com o tipo (acúmulo de funções ou transferência) e o OK final do DH.</p>
        </div>
        {moves.length > 0 ? (
          <div className="divide-y divide-gray-100">
            {moves.map(m => <MoveItem key={`${m.kind}-${m.id}`} item={m} />)}
          </div>
        ) : (
          <div className="p-10 text-center">
            <p className="text-gray-400 text-sm">Nenhuma movimentação registrada para esta pessoa.</p>
          </div>
        )}
      </section>
    </main>
  )
}
