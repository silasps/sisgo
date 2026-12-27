import { notFound } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { Ticket } from 'lucide-react'
import { eventLinks } from '@/lib/events/eventHub'
import { loadEventArea } from '@/lib/events/eventArea'
import { checkinDay, checkinModeFor, eventDatesLabel } from '@/lib/events/tickets'
import { readEventData } from '@/lib/school/eventForm'
import { applicationPeople } from '@/lib/students/classCapacity'
import { getOrCreateShortLink } from '@/lib/shortLinks'
import type { FormConfig } from '@/lib/school/formConfig'
import type { ReceiptCheck } from '@/lib/payments/receiptCheck'
import { ContactButtons } from '@/components/inscricoes/ContactButtons'
import { CopyEnrollLink } from './CopyEnrollLink'

type Props = { params: Promise<{ slug: string; classId: string }>; searchParams: Promise<{ situacao?: string }> }

/** Filtro da lista pelos cartões do topo (?situacao=). */
const FILTERS = {
  analise: 'Em análise',
  aprovadas: 'Aprovadas',
  espera: 'Lista de espera',
  pagamento: 'Pagamento a conferir',
} as const
type Filter = keyof typeof FILTERS

type AppRow = {
  id: string
  status: string
  current_section: number | null
  created_at: string
  updated_at: string
  group_role: string | null
  form_data: Record<string, unknown> | null
  school_interest_forms: { status: string } | null
}

type Chip = { label: string; tone: string }

const TONE = {
  green: 'bg-green-50 text-green-700',
  blue: 'bg-blue-50 text-blue-700',
  amber: 'bg-amber-50 text-amber-700',
  indigo: 'bg-indigo-50 text-indigo-700',
  gray: 'bg-gray-100 text-gray-500',
  red: 'bg-red-50 text-red-700',
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

function when(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function section(fd: Record<string, unknown> | null, key: string): Record<string, string> {
  return ((fd?.[key] as Record<string, string> | undefined) ?? {})
}

// Painel de um evento: o que chegou (inscrições enviadas, com situação e
// pagamento), quem começou e não terminou (para a equipe ir atrás) e os
// atalhos do evento — tudo o que antes ficava espalhado entre Inscrições,
// Escolas → turma → Participantes e Check-in.
export default async function EventoPainelPage({ params, searchParams }: Props) {
  const { slug, classId } = await params
  const { situacao } = await searchParams
  const filter: Filter | null = situacao && situacao in FILTERS ? situacao as Filter : null
  // Acesso já conferido no layout (credenciador vai pro leitor).
  const { db, user, orgId } = await loadEventArea(slug, classId)
  const org = { id: orgId }

  const { data: turma } = await db.from('school_classes')
    .select('id, name, starts_at, ends_at, location, registrations_open, max_students, school_id, form_config, schools!inner(id, name, slug, organization_id, school_type, form_config)')
    .eq('id', classId).maybeSingle()
  const school = turma?.schools as unknown as { id: string; name: string; slug: string | null; organization_id: string; school_type: string; form_config: FormConfig | null } | undefined
  if (!turma || !school || school.organization_id !== org.id || school.school_type !== 'evento') notFound()

  const links = eventLinks(slug, { id: classId })
  const enrollPath = `/${slug}/escola/${school.slug ?? school.id}/turma/${classId}/matricula`
  const day = checkinDay(checkinModeFor(school.form_config, turma.form_config as FormConfig | null), turma.starts_at)

  const [{ data: appRows }, { count: tickets }, { count: checkins }, shortUrl] = await Promise.all([
    db.from('school_applications')
      .select('id, status, current_section, created_at, updated_at, group_role, form_data, school_interest_forms(status)')
      .eq('class_id', classId)
      .order('created_at', { ascending: false }),
    db.from('event_tickets').select('id', { count: 'exact', head: true }).eq('class_id', classId).is('revoked_at', null),
    db.from('event_checkins').select('id', { count: 'exact', head: true }).eq('class_id', classId).eq('day', day),
    turma.registrations_open
      ? getOrCreateShortLink({ organizationId: org.id, targetPath: enrollPath, createdBy: user.id }).catch(() => null)
      : Promise.resolve(null),
  ])
  const rows = (appRows ?? []) as unknown as AppRow[]

  // Familiar inscrito pela família tem linha própria, mas aparece dentro da
  // inscrição do responsável (as pessoas contam lá — applicationPeople).
  const isFamilyMember = (r: AppRow) => !!readEventData(r.form_data)?.membro || (!!r.group_role && r.group_role !== 'responsavel')
  const discarded = (r: AppRow) => ['descartado', 'excluido'].includes(r.school_interest_forms?.status ?? '') || r.status === 'recusado'

  const submitted = rows.filter(r => r.status !== 'rascunho' && !isFamilyMember(r) && !discarded(r))
  const discardedCount = rows.filter(r => r.status !== 'rascunho' && !isFamilyMember(r) && discarded(r)).length
  const drafts = rows.filter(r => r.status === 'rascunho')
  const started = drafts
    .filter(r => (section(r.form_data, 's1').nome ?? '').trim())
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  const emptyOpens = drafts.length - started.length

  const list = submitted.map(r => {
    const ev = readEventData(r.form_data)
    const s1 = section(r.form_data, 's1')
    const s5 = section(r.form_data, 's5')
    const people = applicationPeople(r.form_data)
    const approved = r.status === 'aprovado' || r.school_interest_forms?.status === 'convertido'
    const waitlist = !approved && !!ev?.lista_espera
    const situacao: Chip = approved ? { label: 'Aprovada', tone: TONE.green }
      : waitlist ? { label: 'Lista de espera', tone: TONE.amber }
      : { label: 'Em análise', tone: TONE.blue }
    const total = ev?.valor?.total ?? 0
    const receiptData = r.form_data?.payment_receipt as { path?: string; check?: ReceiptCheck } | undefined
    const receipt = receiptData?.path
    // Leitura automática do comprovante (lib/payments/receiptCheck.ts): só um indício, a equipe confere.
    const check = receiptData?.check
    const receiptChip: Chip = check?.verdict === 'nao_parece' ? { label: 'Comprovante não parece Pix', tone: TONE.red }
      : check?.verdict === 'duvida' ? { label: 'Comprovante a conferir', tone: TONE.amber }
      : check?.verdict === 'ok' && check.amount_ok ? { label: 'Comprovante: valor confere', tone: TONE.indigo }
      : { label: 'Comprovante enviado', tone: TONE.indigo }
    const pagamento: Chip | null = ev?.pagamento ? { label: 'Pago', tone: TONE.green }
      : receipt ? receiptChip
      : total > 0 && !waitlist ? { label: 'Aguardando pagamento', tone: TONE.amber }
      : null
    const familia = (ev?.familia ?? []).map(m => m.nome.split(' ')[0]).filter(Boolean)
    return { r, nome: s1.nome || '(sem nome)', email: s5.email, celular: s5.celular, people, approved, waitlist, situacao, pagamento, total, familia }
  })

  const peopleIn = list.filter(i => !i.waitlist).reduce((sum, i) => sum + i.people, 0)
  const emAnalise = list.filter(i => !i.approved && !i.waitlist).length
  const aprovadas = list.filter(i => i.approved).length
  const espera = list.filter(i => i.waitlist).length
  const aguardando = list.filter(i => !!i.pagamento && i.pagamento.label !== 'Pago').length

  // Cartão com número leva à lista (filtrada, na mesma tela) — sem número, não é link.
  const ev = links.painel
  const kpis: { label: string; value: string; hint?: string; href?: string; active?: boolean }[] = [
    { label: 'Pessoas inscritas', value: String(peopleIn), hint: turma.max_students ? `de ${turma.max_students} vagas` : undefined, href: list.length ? `${ev}#inscricoes` : undefined, active: false },
    { label: 'Em análise', value: String(emAnalise), href: emAnalise ? `${ev}?situacao=analise#inscricoes` : undefined, active: filter === 'analise' },
    { label: 'Aprovadas', value: String(aprovadas), href: aprovadas ? `${ev}?situacao=aprovadas#inscricoes` : undefined, active: filter === 'aprovadas' },
    ...(espera ? [{ label: 'Lista de espera', value: String(espera), href: `${ev}?situacao=espera#inscricoes`, active: filter === 'espera' }] : []),
    ...(aguardando ? [{ label: 'Pagamento a conferir', value: String(aguardando), href: `${ev}?situacao=pagamento#inscricoes`, active: filter === 'pagamento' }] : []),
    { label: 'Preenchendo agora', value: String(started.length), hint: 'começaram e não enviaram', href: started.length ? `${ev}#preenchendo` : undefined },
    { label: 'Check-in', value: `${checkins ?? 0}/${tickets ?? 0}`, hint: 'hoje / ingressos', href: tickets ? links.checkin : undefined },
  ]
  const shown = !filter ? list : list.filter(i =>
    filter === 'analise' ? !i.approved && !i.waitlist
    : filter === 'aprovadas' ? i.approved
    : filter === 'espera' ? i.waitlist
    : !!i.pagamento && i.pagamento.label !== 'Pago')

  return (
    <main className="p-4 md:p-6 max-w-4xl mx-auto space-y-5">
      {/* Nome do evento e abas vêm do layout da área do evento. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-500">{[eventDatesLabel(turma.starts_at, turma.ends_at), turma.location].filter(Boolean).join(' · ') || 'Sem data definida'}</p>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${turma.registrations_open ? TONE.green : TONE.gray}`}>
          {turma.registrations_open ? 'Inscrições abertas' : 'Inscrições fechadas'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Link href={links.ingressos}
          className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white p-3 text-sm font-semibold text-gray-700 hover:border-brand-300 hover:bg-brand-50/40">
          <Ticket className="size-5 shrink-0 text-brand-600" /> Ingressos e credenciadores
        </Link>
        {turma.registrations_open && <CopyEnrollLink path={enrollPath} shortUrl={shortUrl} />}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {kpis.map(k => {
          const body = (
            <>
              <p className="text-xs text-gray-500">{k.label}</p>
              <p className="text-2xl font-bold text-gray-900">{k.value}</p>
              {k.hint && <p className="text-[11px] text-gray-400">{k.hint}</p>}
            </>
          )
          return k.href ? (
            <Link key={k.label} href={k.href} aria-current={k.active ? 'true' : undefined}
              className={`block rounded-xl border bg-white p-3 transition-colors hover:border-brand-300 hover:bg-brand-50/40 ${k.active ? 'border-brand-400 ring-1 ring-brand-300' : 'border-gray-200'}`}>
              {body}
            </Link>
          ) : (
            <div key={k.label} className="rounded-xl border border-gray-200 bg-white p-3">{body}</div>
          )
        })}
      </div>

      <section id="inscricoes" className="scroll-mt-4 rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-100 px-4 py-3">
          <h2 className="font-semibold text-gray-900">
            {filter ? <>{FILTERS[filter]} ({shown.length} de {list.length})</> : <>Inscrições enviadas ({list.length})</>}
          </h2>
          {filter
            ? <Link href={`${ev}#inscricoes`} className="text-xs font-semibold text-brand-600 hover:text-brand-800">Ver todas</Link>
            : <p className="text-xs text-gray-500">Para aprovar, use &quot;Aprovar&quot; (abre em Inscrições).</p>}
        </div>
        {list.length === 0 ? (
          <p className="px-4 py-5 text-sm text-gray-500">
            Nenhuma inscrição enviada ainda.{' '}
            {turma.registrations_open ? 'Compartilhe o link de inscrição acima para começar a receber.' : 'As inscrições desta edição estão fechadas — abra em Configurar para receber.'}
          </p>
        ) : shown.length === 0 ? (
          <p className="px-4 py-5 text-sm text-gray-500">
            Nenhuma inscrição nesta situação agora. <Link href={`${ev}#inscricoes`} className="font-semibold text-brand-600 hover:text-brand-800">Ver todas</Link>
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {shown.map(i => (
              <li key={i.r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-gray-900">{i.nome}</p>
                  <p className="text-xs text-gray-500">
                    {i.people} {i.people === 1 ? 'pessoa' : 'pessoas'}
                    {i.familia.length > 0 && <> · com {i.familia.join(', ')}</>}
                    {i.total > 0 && <> · {BRL.format(i.total)}</>}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${i.situacao.tone}`}>{i.situacao.label}</span>
                  {i.pagamento && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${i.pagamento.tone}`}>{i.pagamento.label}</span>}
                </div>
                <div className="flex items-center gap-2">
                  <ContactButtons name={i.nome} email={i.email} phone={i.celular} subject={`Sua inscrição — ${turma.name}`} />
                  <Link href={`/${slug}/inscricoes/formulario/${i.r.id}`} className="text-xs font-semibold text-brand-600 hover:text-brand-800">Ver</Link>
                  {!i.approved && (
                    <Link href={`/${slug}/inscricoes?q=${encodeURIComponent(i.email || i.nome)}`} className="text-xs font-semibold text-brand-600 hover:text-brand-800">Aprovar</Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {discardedCount > 0 && <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-400">{discardedCount} descartada(s) ou recusada(s) não aparecem aqui.</p>}
      </section>

      <section id="preenchendo" className="scroll-mt-4 rounded-xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 px-4 py-3">
          <h2 className="font-semibold text-gray-900">Começaram e ainda não enviaram ({started.length})</h2>
          <p className="text-xs text-gray-500">O que já preencheram fica guardado. Dá para chamar pelo contato que deixaram e ajudar a terminar.</p>
        </div>
        {started.length === 0 ? (
          <p className="px-4 py-5 text-sm text-gray-500">Ninguém com inscrição pela metade.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {started.map(r => {
              const s1 = section(r.form_data, 's1')
              const s5 = section(r.form_data, 's5')
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-gray-900">{s1.nome}</p>
                    <p className="text-xs text-gray-500">Parou na etapa {r.current_section ?? 1} · última vez em {when(r.updated_at)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <ContactButtons name={s1.nome} email={s5.email} phone={s5.celular} subject={`Sua inscrição — ${turma.name}`} />
                    <Link href={`/${slug}/inscricoes/formulario/${r.id}`} className="text-xs font-semibold text-brand-600 hover:text-brand-800">Ver respostas</Link>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {emptyOpens > 0 && (
          <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-400">
            Mais {emptyOpens} {emptyOpens === 1 ? 'abertura' : 'aberturas'} do link sem nada preenchido (inclui prévias de link do WhatsApp).
          </p>
        )}
      </section>
    </main>
  )
}
