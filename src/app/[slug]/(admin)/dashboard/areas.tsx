import Link from '@/components/ui/PrefetchLink'
import type { ReactNode } from 'react'
import type { createClient } from '@/lib/supabase/server'
import type { createAdminClient } from '@/lib/supabase/admin'
import {
  getMyMinistries, getMySchools,
  type LinkedMinistry, type LinkedSchool, type UnitAccessContext,
} from '@/lib/auth/unit-access'
import {
  Users, AlertTriangle, Home, BookOpen, ClipboardList, GraduationCap,
} from 'lucide-react'
import { StatCard, StatSummary, SectionCard, EmptyState, type StatNote } from './ui'
import { getOpenStaffCandidatesForUnit, type UnitCandidate } from '@/lib/staff/unitCandidates'
import type { AreaTab } from './AreaTabs'
import { MiniCalendar } from './MiniCalendar'
import { PersonalAccountCard } from './PersonalAccountCard'

type ServerClient = Awaited<ReturnType<typeof createClient>>
type AdminClient = ReturnType<typeof createAdminClient>

export type MyAreas = { ministries: LinkedMinistry[]; schools: LinkedSchool[] }

export type CalendarEventRow = { id: string; title: string; event_type: string; starts_at: string }

/**
 * Ministérios e escolas que o usuário acumula — os mesmos vínculos que
 * liberam a entrada em /ministerios/[id] e /escolas/[id] (lib/auth/unit-access),
 * então toda aba abre sem 404.
 */
export async function getMyAreas(ctx: UnitAccessContext): Promise<MyAreas> {
  const [ministries, schools] = await Promise.all([getMyMinistries(ctx), getMySchools(ctx)])
  return { ministries, schools }
}

/**
 * Uma aba + faixa (hero) + painel por ministério/escola, com os dados de
 * cada um já carregados. A faixa vem separada do painel pra poder subir
 * pro topo da Início (antes dos anúncios), acompanhando a aba ativa.
 */
export async function buildAreaTabs({ supabase, sbAdmin, slug, orgId, userId, areas, laundryEnabled }: {
  supabase: ServerClient; sbAdmin: AdminClient; slug: string; orgId: string; userId: string; areas: MyAreas
  laundryEnabled: boolean
}): Promise<Array<{ tab: AreaTab; hero: ReactNode; summary: ReactNode; panel: ReactNode }>> {
  // Evento é área própria (menu Eventos): não vira aba de escola na Início.
  if (areas.schools.length > 0) {
    const { data: evRows } = await sbAdmin.from('schools').select('id')
      .in('id', areas.schools.map(s => s.id)).eq('school_type', 'evento')
    const ev = new Set((evRows ?? []).map(r => r.id))
    if (ev.size > 0) areas = { ...areas, schools: areas.schools.filter(s => !ev.has(s.id)) }
  }
  if (areas.ministries.length === 0 && areas.schools.length === 0) return []

  const now = new Date().toISOString()

  const [{ data: ministryHeroRows }, { data: schoolHeroRows }, { count: myReservations }, ministryData, schoolData] = await Promise.all([
    // Foto própria do ministério/escola (mesma usada na página pública,
    // hero_image_url) — cada área com a sua, em vez de repetir o mesmo
    // anúncio geral da organização em todo painel (isso já aparece uma vez
    // só, no topo da Início).
    areas.ministries.length > 0
      ? sbAdmin.from('ministries').select('id, hero_image_url').in('id', areas.ministries.map(m => m.id))
      : Promise.resolve({ data: [] as Array<{ id: string; hero_image_url: string | null }> }),
    areas.schools.length > 0
      ? sbAdmin.from('schools').select('id, hero_image_url, linked_ministry_id').in('id', areas.schools.map(s => s.id))
      : Promise.resolve({ data: [] as Array<{ id: string; hero_image_url: string | null; linked_ministry_id: string | null }> }),
    areas.ministries.length > 0
      ? supabase.from('reservations')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('requested_by', userId)
      : Promise.resolve({ count: 0 }),
    Promise.all(areas.ministries.map(async m => {
      // Janela de -1 a +2 meses a partir de hoje — dá pra navegar uns
      // meses na miniatura sem precisar ir ao servidor de novo a cada clique.
      const calStart = new Date(); calStart.setMonth(calStart.getMonth() - 1, 1)
      const calEnd = new Date(); calEnd.setMonth(calEnd.getMonth() + 3, 0)
      const [{ count: pending }, { count: members }, { data: eventsRaw }, candidates, { data: transfersRaw }, { count: loansOut }] = await Promise.all([
        // Pendências só pra quem lidera (mesmo recorte da RLS). Admin porque a
        // RLS exige o papel lider_ministerio, e aqui quem decide é o vínculo.
        m.link === 'lider'
          ? sbAdmin.from('ministry_pending_requests')
            .select('*', { count: 'exact', head: true })
            .eq('ministry_id', m.id)
            .eq('status', 'pendente')
          : Promise.resolve({ count: 0 }),
        supabase.from('ministry_members')
          .select('*', { count: 'exact', head: true })
          .eq('ministry_id', m.id)
          .eq('active', true),
        sbAdmin.from('ministry_calendar_events')
          .select('id, title, event_type, starts_at')
          .eq('ministry_id', m.id)
          .gte('starts_at', calStart.toISOString())
          .lte('starts_at', calEnd.toISOString())
          .order('starts_at', { ascending: true }),
        // Inscrições de obreiro em andamento pra este ministério — mesmo
        // recorte de "Candidatos em andamento" do Quadro de Obreiros (só líder).
        m.link === 'lider'
          ? getOpenStaffCandidatesForUnit(orgId, slug, { type: 'ministry', id: m.id })
          : Promise.resolve([] as UnitCandidate[]),
        // Esperando o líder daqui: transferência de outro ministério pra cá
        // (aceitar/recusar) e pedido de um obreiro daqui feito por outra
        // unidade (staff_loans) — mesmo recorte do contador de Pendentes no menu.
        // A transferência já aceita (aceito_destino) só espera o DH: conta como
        // "chegando" em Membros, não como pendência do líder.
        m.link === 'lider'
          ? sbAdmin.from('ministry_transfers').select('status')
            .eq('to_ministry_id', m.id).in('status', ['pendente_destino', 'aceito_destino'])
          : Promise.resolve({ data: [] as Array<{ status: string }> }),
        m.link === 'lider'
          ? sbAdmin.from('staff_loans').select('*', { count: 'exact', head: true })
            .eq('from_ministry_id', m.id).eq('status', 'pendente')
          : Promise.resolve({ count: 0 }),
      ])
      return {
        transfersIn: (transfersRaw ?? []).filter(t => t.status === 'pendente_destino').length,
        transfersAccepted: (transfersRaw ?? []).filter(t => t.status === 'aceito_destino').length,
        loansOut: loansOut ?? 0,
        pending: pending ?? 0,
        members: members ?? 0,
        events: (eventsRaw ?? []) as CalendarEventRow[],
        candidates: summarizeCandidates(candidates),
      }
    })),
    Promise.all(areas.schools.map(async s => {
      const [{ count: classes }, { count: interests }, { count: applications }, { data: activeClasses }] = await Promise.all([
        supabase.from('school_classes')
          .select('*', { count: 'exact', head: true })
          .eq('school_id', s.id)
          .gte('ends_at', now),
        sbAdmin.from('school_interest_forms')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', orgId)
          .eq('school_id', s.id)
          .not('status', 'in', '("convertido","descartado")'),
        supabase.from('student_applications')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', orgId)
          .eq('school_id', s.id)
          .in('status', ['pendente', 'em_analise']),
        supabase.from('school_classes')
          .select('id, name, starts_at, ends_at')
          .eq('school_id', s.id)
          .gte('ends_at', now)
          .order('starts_at', { ascending: true })
          .limit(5),
      ])
      return {
        classes: classes ?? 0,
        interests: interests ?? 0,
        applications: applications ?? 0,
        activeClasses: (activeClasses ?? []) as ClassRow[],
      }
    })),
  ])

  const heroByMinistry = new Map((ministryHeroRows ?? []).map(r => [r.id, r.hero_image_url]))
  const heroBySchool = new Map((schoolHeroRows ?? []).map(r => [r.id, r.hero_image_url]))

  // Escola é "o lado aluno" de um ministério quando tem linked_ministry_id
  // pra um ministério que a própria pessoa também acumula — nesse caso
  // getMySchools já devolve essa escola automaticamente (unit-access.ts),
  // e sem esse merge ela virava uma SEGUNDA aba com o mesmo nome do
  // ministério (ex.: "ETED Comunicadores" duas vezes). Pessoas/obreiros são
  // sempre do ministério; a escola entra como seção "Alunos" dentro da
  // mesma aba, não como aba própria.
  const linkedMinistryIdBySchoolId = new Map((schoolHeroRows ?? []).map(r => [r.id, r.linked_ministry_id]))
  const myMinistryIds = new Set(areas.ministries.map(m => m.id))
  const absorbedSchoolIds = new Set<string>()
  const schoolIndexByMinistryId = new Map<string, number>()
  areas.schools.forEach((s, i) => {
    const linkedMinistryId = linkedMinistryIdBySchoolId.get(s.id)
    if (linkedMinistryId && myMinistryIds.has(linkedMinistryId)) {
      absorbedSchoolIds.add(s.id)
      schoolIndexByMinistryId.set(linkedMinistryId, i)
    }
  })

  return [
    ...areas.ministries.map((m, i) => {
      const d = ministryData[i]
      const schoolIdx = schoolIndexByMinistryId.get(m.id)
      const linkedSchool = schoolIdx !== undefined ? areas.schools[schoolIdx] : null
      const linkedSchoolData = schoolIdx !== undefined ? schoolData[schoolIdx] : null
      return {
        tab: {
          key: `ministerio-${m.id}`,
          label: m.name,
          kind: 'ministerio' as const,
          badge: (m.link === 'lider' ? d.pending + d.candidates.leaderActions + d.transfersIn + d.loansOut : 0) + (linkedSchoolData?.applications ?? 0) || undefined,
        },
        hero: (
          <AreaHero
            key={`ministerio-hero-${m.id}`}
            kicker={`Ministério · ${m.link === 'lider' ? 'Líder' : 'Membro'}`}
            title={m.longName || m.name}
            heroImageUrl={heroByMinistry.get(m.id) ?? null}
          />
        ),
        summary: (
          <MinistrySummary
            slug={slug}
            ministry={m}
            pending={d.pending}
            transfersIn={d.transfersIn}
            transfersAccepted={d.transfersAccepted}
            loansOut={d.loansOut}
            candidates={d.candidates}
            members={d.members}
            reservations={myReservations ?? 0}
          />
        ),
        panel: (
          <MinistryPanel
            key={`ministerio-${m.id}`}
            slug={slug}
            orgId={orgId}
            userId={userId}
            laundryEnabled={laundryEnabled}
            ministry={m}
            events={d.events}
            linkedSchool={linkedSchool}
            linkedSchoolData={linkedSchoolData}
          />
        ),
      }
    }),
    ...areas.schools
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => !absorbedSchoolIds.has(s.id))
      .map(({ s, i }) => {
        const d = schoolData[i]
        return {
          tab: { key: `escola-${s.id}`, label: s.name, kind: 'escola' as const, badge: d.applications },
          hero: (
            <AreaHero
              key={`escola-hero-${s.id}`}
              kicker={`Escola · ${s.link === 'lider' ? 'Líder' : 'Obreiro'}`}
              title={s.name}
              heroImageUrl={heroBySchool.get(s.id) ?? null}
            />
          ),
          summary: <SchoolSummary slug={slug} school={s} {...d} />,
          panel: <SchoolPanel key={`escola-${s.id}`} slug={slug} orgId={orgId} userId={userId} laundryEnabled={laundryEnabled} school={s} {...d} />,
        }
      }),
  ]
}

// ── Painéis ─────────────────────────────────────────────────

// Foto própria da área (hero_image_url, a mesma da página pública) — cada
// ministério/escola com a sua, em vez de repetir o anúncio geral da
// organização (esse já aparece uma vez só, no topo da Início).
function AreaHero({ kicker, title, heroImageUrl }: { kicker: string; title: string; heroImageUrl: string | null }) {
  if (!heroImageUrl) {
    return (
      <div className="rounded-xl bg-gradient-to-r from-brand-500 to-brand-600 text-white p-4 md:p-5">
        <p className="text-xs uppercase tracking-wide text-white/70">{kicker}</p>
        <p className="text-lg font-bold leading-tight">{title}</p>
      </div>
    )
  }
  return (
    <div className="relative w-full rounded-xl overflow-hidden bg-gray-900" style={{ aspectRatio: '16 / 9', maxHeight: 280 }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- imagem pública do bucket, não passa pelo otimizador */}
      <img src={heroImageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4">
        <p className="text-[10px] uppercase tracking-wide text-white/85">{kicker}</p>
        <p className="text-base sm:text-lg font-bold text-white leading-tight">{title}</p>
      </div>
    </div>
  )
}

function QuickLink({ href, title, description }: { href: string; title: string; description: string }) {
  return (
    <Link href={href} className="group bg-white rounded-xl border border-gray-200 p-4 transition-all hover:shadow-md hover:-translate-y-0.5">
      <p className="text-sm font-semibold text-gray-900 group-hover:text-brand-600 transition-colors">{title}</p>
      <p className="text-xs text-gray-500 mt-0.5">{description}</p>
    </Link>
  )
}

type ClassRow = { id: string; name: string; starts_at: string | null; ends_at: string | null }
type SchoolStatsData = { classes: number; interests: number; applications: number; activeClasses: ClassRow[] }

// ── Inscrições de obreiro no resumo do ministério ──────────────
// Membros ganha "N em inscrição" (todo mundo no processo = os próximos
// membros); Pendências soma só as inscrições em que a próxima ação é do
// líder — contato da pré-inscrição e, no fim, a hospedagem (FLUXO_INSCRICAO_
// OBREIROS.md). Formulário com a pessoa, recomendações (pastor e
// amigo) e verificações do DH não são pendência do líder: ele só acompanha.
const CANDIDATE_BUCKETS = [
  { key: 'aguardando', label: 'Aguardando contato', mine: true },
  { key: 'contato', label: 'Em contato', mine: true },
  { key: 'formulario', label: 'Formulário com a pessoa', mine: false },
  { key: 'pastor', label: 'Recomendação do pastor', mine: false },
  { key: 'amigo', label: 'Recomendação do amigo', mine: false },
  { key: 'verificacao', label: 'Verificação de antecedentes', mine: false },
  { key: 'hospedagem', label: 'Hospedagem', mine: true },
  { key: 'aprovacao', label: 'Aprovação final', mine: false },
] as const
type CandidateBucketKey = (typeof CANDIDATE_BUCKETS)[number]['key']

function candidateBucket(c: UnitCandidate): CandidateBucketKey {
  // statusLabel só vem preenchido na fase de contato (lib/staff/unitCandidates).
  if (c.statusLabel === 'Aguardando contato') return 'aguardando'
  if (c.statusLabel === 'Em contato') return 'contato'
  switch (c.stages.find(st => st.status === 'current')?.label) {
    case 'Formulário enviado': return 'formulario'
    case 'Recomendação do pastor': return 'pastor'
    case 'Recomendação do amigo': return 'amigo'
    case 'Verificação de antecedentes': return 'verificacao'
    case 'Hospedagem': return 'hospedagem'
    default: return 'aprovacao'
  }
}

type CandidateSummary = {
  total: number
  leaderActions: number
  buckets: Array<{ label: string; value: number; mine: boolean }>
}

function summarizeCandidates(candidates: UnitCandidate[]): CandidateSummary {
  const counts = new Map<CandidateBucketKey, number>()
  for (const c of candidates) {
    const k = candidateBucket(c)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const buckets = CANDIDATE_BUCKETS
    .map(b => ({ label: b.label, value: counts.get(b.key) ?? 0, mine: b.mine }))
    .filter(b => b.value > 0)
  return {
    total: candidates.length,
    leaderActions: buckets.filter(b => b.mine).reduce((n, b) => n + b.value, 0),
    buckets,
  }
}

// Membros: quem está chegando — inscrições em andamento e transferências de
// outro ministério pra cá. Pendências: o que espera o líder — inscrição na
// vez dele, transferência pra aceitar/recusar, pedido de obreiro daqui feito
// por outra unidade e pedidos dele ao DH.
function MinistrySummary({ slug, ministry, pending, transfersIn, transfersAccepted, loansOut, candidates, members, reservations }: {
  slug: string; ministry: LinkedMinistry; pending: number; transfersIn: number; transfersAccepted: number; loansOut: number
  candidates: CandidateSummary; members: number; reservations: number
}) {
  const base = `/${slug}/ministerios/${ministry.id}`
  const candidatesHref = `${base}/equipe#candidatos-em-andamento`
  const transfersHref = `${base}/equipe#transferencias-recebidas`
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

  const transfersArriving = transfersIn + transfersAccepted
  const arriving = candidates.total + transfersArriving
  const membersNote: StatNote | null = arriving > 0 ? {
    text: candidates.total > 0 && transfersArriving > 0 ? `${arriving} chegando`
      : transfersArriving > 0 ? `${transfersArriving} em transferência`
      : `${candidates.total} em inscrição`,
    href: transfersIn > 0 ? transfersHref
      : transfersAccepted > 0 ? `${base}/equipe#transferencias-chegando`
      : candidatesHref,
    title: transfersArriving > 0 ? 'Chegando ao ministério' : 'Inscrições de obreiro em andamento',
    details: [
      ...(transfersIn > 0 ? [{ label: 'Transferência para cá — falta você responder', value: transfersIn, mine: true }] : []),
      ...(transfersAccepted > 0 ? [{ label: 'Transferência aceita — falta o OK do DH', value: transfersAccepted }] : []),
      ...candidates.buckets,
    ],
  } : null

  const waiting = [
    { kind: 'transfer', value: transfersIn, text: plural(transfersIn, 'transferência', 'transferências'), href: transfersHref },
    { kind: 'loan', value: loansOut, text: plural(loansOut, 'pedido de obreiro', 'pedidos de obreiro'), href: `${base}/equipe` },
    { kind: 'inscricao', value: candidates.leaderActions, text: `${candidates.leaderActions} de inscrição`, href: candidatesHref },
  ].filter(w => w.value > 0)
  const leaderItems = waiting.reduce((n, w) => n + w.value, 0)
  const pendingNote: StatNote | null = leaderItems > 0 ? {
    text: waiting.length > 1 ? `${leaderItems} esperando você` : waiting[0].text,
    href: waiting[0].href,
    title: 'Esperando você',
    details: [
      ...(transfersIn > 0 ? [{ label: 'Transferência recebida — aceitar ou recusar', value: transfersIn, mine: true }] : []),
      ...(loansOut > 0 ? [{ label: 'Pedido de um obreiro seu por outra unidade', value: loansOut, mine: true }] : []),
      ...(pending > 0 ? [{ label: 'Pedidos para entrar no ministério', value: pending }] : []),
      ...candidates.buckets.filter(b => b.mine),
    ],
  } : null
  return (
    <StatSummary subtitle={ministry.name}>
      <StatCard label="Membros" value={members} icon={Users} href={`${base}/equipe`} color="teal" note={membersNote} />
      {ministry.link === 'lider' && (
        <StatCard
          label="Pendências"
          value={pending + leaderItems}
          icon={AlertTriangle}
          href={`${base}/equipe`}
          color="pink"
          note={pendingNote}
        />
      )}
      <StatCard label="Reservas" value={reservations} icon={Home} href={`/${slug}/reservas?unidade=ministerio:${ministry.id}`} color="orange" />
    </StatSummary>
  )
}

function MinistryPanel({ slug, orgId, userId, laundryEnabled, ministry, events, linkedSchool, linkedSchoolData }: {
  slug: string; orgId: string; userId: string; laundryEnabled: boolean
  ministry: LinkedMinistry
  events: CalendarEventRow[]
  // Ministério que também é o lado obreiro de uma escola (linked_ministry_id)
  // — a gestão de alunos entra como seção aqui, não como aba própria (ver
  // comentário em buildAreaTabs sobre o merge).
  linkedSchool: LinkedSchool | null
  linkedSchoolData: SchoolStatsData | null
}) {
  const base = `/${slug}/ministerios/${ministry.id}`
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <QuickLink href={base} title="Geral" description="Visão geral do ministério" />
        <QuickLink href={`${base}/equipe`} title="Equipe" description="Membros e solicitações" />
      </div>
      <PersonalAccountCard slug={slug} orgId={orgId} userId={userId} laundryEnabled={laundryEnabled} />
      <MiniCalendar slug={slug} events={events} />
      {linkedSchool && linkedSchoolData && (
        <div className="pt-1 border-t border-gray-100 space-y-4">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1 mt-4">
            Escola · {linkedSchool.name}
          </p>
          <SchoolStatsGrid slug={slug} school={linkedSchool} {...linkedSchoolData} />
          <SchoolActiveClassesCard slug={slug} school={linkedSchool} activeClasses={linkedSchoolData.activeClasses} />
        </div>
      )}
    </>
  )
}

function SchoolStatCards({ slug, school, classes, interests, applications }: {
  slug: string; school: LinkedSchool
} & Omit<SchoolStatsData, 'activeClasses'>) {
  const base = `/${slug}/escolas/${school.id}`
  return [
    <StatCard key="turmas" label="Turmas ativas" value={classes} icon={BookOpen} href={`${base}/turmas`} color="orange" />,
    <StatCard key="pre" label="Pré-inscrições" value={interests} icon={ClipboardList} href={`/${slug}/inscricoes?unidade=escola:${school.id}&etapa=pre_inscricao`} color="blue" />,
    <StatCard key="analise" label="Inscrições em análise" value={applications} icon={GraduationCap} href={`/${slug}/inscricoes?unidade=escola:${school.id}&etapa=candidatura`} color="purple" />,
  ]
}

function SchoolStatsGrid(props: { slug: string; school: LinkedSchool } & Omit<SchoolStatsData, 'activeClasses'>) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 animate-stagger">
      {SchoolStatCards(props)}
    </div>
  )
}

function SchoolSummary({ slug, school, classes, interests, applications }: {
  slug: string; school: LinkedSchool
} & SchoolStatsData) {
  return (
    <StatSummary subtitle={school.name}>
      {SchoolStatCards({ slug, school, classes, interests, applications })}
    </StatSummary>
  )
}

function SchoolActiveClassesCard({ slug, school, activeClasses }: {
  slug: string; school: LinkedSchool; activeClasses: ClassRow[]
}) {
  const base = `/${slug}/escolas/${school.id}`
  const monthYear = (d: string) => new Date(d).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })
  return (
    <SectionCard title="Turmas ativas" href={`${base}/turmas`} linkLabel="Ver turmas">
      {activeClasses.length === 0 ? (
        <EmptyState icon={BookOpen} label="Nenhuma turma ativa nesta escola" />
      ) : (
        <div className="divide-y divide-gray-100">
          {activeClasses.map(c => (
            <Link key={c.id} href={`${base}/turmas/${c.id}`}
              className="flex items-start justify-between py-2.5 px-2 -mx-2 rounded-lg hover:bg-brand-50 transition-colors group">
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-800 group-hover:text-brand-700 transition-colors truncate">{c.name}</p>
                {c.starts_at && c.ends_at && (
                  <p className="text-xs text-gray-400 mt-0.5">{monthYear(c.starts_at)} – {monthYear(c.ends_at)}</p>
                )}
              </div>
              <span className="ml-2 shrink-0 text-xs bg-green-50 text-green-700 border border-green-100 px-2 py-0.5 rounded-full font-medium">
                ativa
              </span>
            </Link>
          ))}
        </div>
      )}
    </SectionCard>
  )
}

function SchoolPanel({ slug, orgId, userId, laundryEnabled, school, ...stats }: {
  slug: string; orgId: string; userId: string; laundryEnabled: boolean
  school: LinkedSchool
} & SchoolStatsData) {
  return (
    <>
      <PersonalAccountCard slug={slug} orgId={orgId} userId={userId} laundryEnabled={laundryEnabled} />
      <SchoolActiveClassesCard slug={slug} school={school} activeClasses={stats.activeClasses} />
    </>
  )
}
