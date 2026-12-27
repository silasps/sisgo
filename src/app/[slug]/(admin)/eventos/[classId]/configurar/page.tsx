import Link from '@/components/ui/PrefetchLink'
import { notFound, redirect } from 'next/navigation'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { EventLinkFields } from '@/components/events/EventLinkFields'
import { loadEventArea } from '@/lib/events/eventArea'
import { eventLinkColumns, eventLinkLabels, eventLinkOf, eventLinkOptions, parseEventLink } from '@/lib/events/eventOwnership'
import { asReceiver, eventUnit, unitKey } from '@/lib/finance/receiving'
import { ReceiveOverrideField } from '@/components/finance/ReceiveOverrideField'
import { requirePaymentManager } from '../../../configuracoes/pagamentos-inscricoes/auth'
import { TurmaEditor } from '../../../escolas/[id]/turmas/[classId]/TurmaEditor'

type Props = {
  params: Promise<{ slug: string; classId: string }>
  searchParams: Promise<{ checkin_msg?: string; checkin_err?: string }>
}

const inputCls = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400'

// Configurar o evento: em cima o evento como um todo (nome, quem organiza,
// ligado a escola/turma — lib/events/eventOwnership.ts); embaixo a edição
// (datas, vagas, valores, inscrições abertas, link, check-in).
export default async function EventoConfigurarPage({ params, searchParams }: Props) {
  const { slug, classId } = await params
  const sp = await searchParams
  const area = await loadEventArea(slug, classId)

  const [{ data: ev }, { count: editions }, managesPayments] = await Promise.all([
    area.db.from('schools').select('id, name, event_ministry_id, event_school_id, event_class_id, receive_override').eq('id', area.schoolId).single(),
    area.db.from('school_classes').select('id', { count: 'exact', head: true }).eq('school_id', area.schoolId),
    requirePaymentManager(slug),
  ])
  if (!ev) notFound()
  const current = eventLinkOf(ev)
  const options = area.canConfigure ? await eventLinkOptions(area.db, area.ctx, current) : null
  const linkLabel = options ? null : (await eventLinkLabels(area.db, [ev])).get(ev.id) ?? null
  const base = `/${slug}/escolas/${area.schoolId}`

  async function salvarEvento(fd: FormData) {
    'use server'
    const a = await loadEventArea(slug, classId)
    if (!a.canConfigure) return
    const { data: row } = await a.db.from('schools').select('name, event_ministry_id, event_school_id, event_class_id, receive_override').eq('id', a.schoolId).single()
    if (!row) return
    const link = parseEventLink(fd, await eventLinkOptions(a.db, a.ctx, eventLinkOf(row)))
    const name = String(fd.get('event_name') ?? '').trim() || row.name
    const columns = eventLinkColumns(link)
    // Só quem cuida do recebimento muda quem recebe. Se o evento troca de dono,
    // a exceção dada ao dono antigo cai: volta ao padrão do novo.
    const key = (r: Parameters<typeof eventUnit>[0]) => { const u = eventUnit(r); return u && unitKey(u) }
    const receive_override = await requirePaymentManager(slug)
      ? asReceiver(fd.get('receive_override'))
      : key(row) === key(columns) ? asReceiver(row.receive_override) : null
    await a.db.from('schools').update({ name, ...columns, receive_override }).eq('id', a.schoolId)
    // Edição com o mesmo nome do evento (o caso comum, uma edição só): renomeia junto.
    if (name !== row.name && a.editionName === row.name) {
      await a.db.from('school_classes').update({ name }).eq('id', classId)
    }
    redirect(`/${slug}/eventos/${classId}/configurar?flash_success=${encodeURIComponent('Evento salvo.')}`)
  }

  return (
    <>
      <div className="px-4 pt-4 md:px-6 md:pt-6">
        <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
          <div>
            <h2 className="font-semibold text-gray-900">Sobre o evento</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Vale para todas as edições. Abaixo ficam as datas, vagas e inscrições desta edição.
            </p>
          </div>
          {options ? (
            <form action={salvarEvento} className="space-y-4">
              <div>
                <label htmlFor="ev-name" className="block text-xs font-medium text-gray-500 mb-1">Nome do evento</label>
                <input id="ev-name" name="event_name" required defaultValue={ev.name} className={inputCls} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <EventLinkFields options={options} value={current} />
                {managesPayments && <ReceiveOverrideField id="ev-receiver" value={asReceiver(ev.receive_override)} hint="Só vale se o evento for de um ministério ou estiver ligado a uma escola. O padrão de cada um fica em Financeiro, Repasses." />}
              </div>
              <div className="flex justify-end">
                <SubmitButton pendingText="Salvando…" className="px-5 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-semibold rounded-lg">
                  Salvar evento
                </SubmitButton>
              </div>
            </form>
          ) : (
            <p className="text-sm text-gray-600">{linkLabel ?? 'Evento independente, organizado pela base.'}</p>
          )}
          {/* O que ainda mora nas telas do registro do evento (contato, página
              pública, equipe, outras edições) — com as abas do evento, não de escola. */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-gray-100 pt-3 text-xs font-semibold">
            {area.canConfigure && <Link href={`${base}/configuracoes`} className="text-brand-600 hover:text-brand-800">Contato, imagem de capa e página pública →</Link>}
            <Link href={`${base}/equipe`} className="text-brand-600 hover:text-brand-800">Equipe do evento →</Link>
            <Link href={`${base}/turmas`} className="text-brand-600 hover:text-brand-800">
              {(editions ?? 0) > 1 ? `Todas as edições (${editions}) →` : 'Criar outra edição →'}
            </Link>
          </div>
        </section>
      </div>
      <TurmaEditor slug={slug} id={area.schoolId} classId={classId} checkin_msg={sp.checkin_msg} checkin_err={sp.checkin_err} />
    </>
  )
}
