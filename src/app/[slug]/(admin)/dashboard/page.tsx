import { Fragment, Suspense } from 'react'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { Header } from '@/components/layout/Header'
import { FinancialMiniChart } from '@/components/ui/FinancialMiniChart'
import Link from '@/components/ui/PrefetchLink'
import { getRolePreview } from '@/lib/role-preview'
import { SusPrompt } from '@/components/research/SusPrompt'
import { isManagementRole } from '@/lib/auth/permissions'
import { getStudentSchoolIds } from '@/lib/school-scope'
import { getVerseOfDay } from '@/lib/votd'
import { StatCard, StatSummary, SectionCard, EmptyState } from './ui'
import { AreaTabs } from './AreaTabs'
import { getMyAreas, buildAreaTabs } from './areas'
import { PersonalAccountCard } from './PersonalAccountCard'
import { HomeTopRow } from './HomeTopRow'
import { VerseOfDayCard } from './VerseOfDayCard'
import { AnnouncementCarousel } from '@/components/ui/AnnouncementCarousel'
import { CalloutDonutChart } from '@/components/ui/CalloutDonutChart'
import { StudentStaffRequestSlot } from '@/components/students/StudentStaffRequestSlot'
import { getOpenProcesses } from '@/lib/processes'
import { ProcessosCard } from '@/components/processos/ProcessosCard'
import type { AnnouncementListItem } from '@/components/ui/AnnouncementList'
import { matchesAudience, formatAudience } from '@/lib/audience-roles'
import type { LucideIcon } from 'lucide-react'
import {
  Users, Briefcase, GraduationCap, BookOpen, Music, Home,
  CalendarDays, AlertTriangle, ClipboardList, CheckCircle2,
  Wallet, LayoutDashboard, MessageSquare, Wrench, UtensilsCrossed, BedDouble,
} from 'lucide-react'

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ area?: string }> }

// Inscrição encerrada — mesma lista de isFinalizado em inscricoes/page.tsx.
// Antes os contadores de "ativas" só tiravam convertido/descartado e contavam
// excluídas, recusadas e canceladas como se ainda estivessem em processo.
const FINALIZED_INSCRICAO_FILTER = '("convertido","aprovado","descartado","reprovado","cancelado","excluido")'

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const PERSON_STATUSES = [
  { key: 'visitante',   label: 'Visitante',   color: '#67E8F9' },
  { key: 'candidato',   label: 'Candidato',   color: '#60A5FA' },
  { key: 'aluno',       label: 'Aluno',       color: '#A78BFA' },
  { key: 'obreiro',     label: 'Obreiro',     color: '#34D399' },
  { key: 'voluntario',  label: 'Voluntário',  color: '#F47920' },
  { key: 'associado',   label: 'Associado',   color: '#F472B6' },
  { key: 'inativo',     label: 'Inativo',     color: '#D1D5DB' },
  { key: 'sem_status',  label: 'Sem status',  color: '#9CA3AF' },
] as const

export default async function BaseDashboard({ params, searchParams }: Props) {
  const { slug } = await params
  const { area: initialArea } = await searchParams
  const supabase = await createClient()

  // Organização, usuário e versículo do dia não dependem um do outro.
  const [{ data: org }, { data: { user } }, verse] = await Promise.all([
    supabase
      .from('organizations')
      .select('id, name, department_assignments, laundry_enabled')
      .eq('slug', slug)
      .single(),
    supabase.auth.getUser(),
    getVerseOfDay(),
  ])

  const orgId = org?.id ?? ''
  const deptAssignments = (org?.department_assignments as Record<string, string> | null)
    ?? { hospitalidade: 'hospitalidade', secretaria: 'secretaria' }
  const laundryEnabled = (org as { laundry_enabled?: boolean } | null)?.laundry_enabled ?? false
  const today = new Date().toISOString()
  // Versículo do dia (buscado acima, em paralelo) — mesmo card pra qualquer
  // papel, sempre logo abaixo dos anúncios (ver renderHome e os blocos de
  // aluno/associado abaixo).

  // ── Discover current user role ──────────────────────────────

  const { data: orgUsers } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user?.id ?? '')
    .eq('active', true)

  const userOrgRows = (orgUsers ?? []) as unknown as Array<{
    organization_id: string | null
    roles: { name: string } | null
  }>
  const superadminRow = userOrgRows.find(row => row.roles?.name === 'superadmin')
  const currentOrgRow = userOrgRows.find(row => row.organization_id === orgId)
  const realRole = superadminRow?.roles?.name ?? currentOrgRow?.roles?.name ?? ''
  const preview = await getRolePreview(realRole)
  const userRole = preview?.role ?? realRole
  const myDepts = Object.entries(deptAssignments)
    .filter(([, assignedRole]) => assignedRole === userRole)
    .map(([dept]) => dept)
  const isManagement = isManagementRole(userRole)
  const isHospitalidade = userRole === 'hospitalidade' || myDepts.includes('hospitalidade')
  const isSecretaria = userRole === 'secretaria'
  const isCozinha = userRole === 'cozinha'
  const isLiderMinisterio = userRole === 'lider_ministerio'
  const isObreiroMinisterio = userRole === 'obreiro_ministerio'
  const isAluno = userRole === 'aluno'
  const isAssociado = userRole === 'associado'
  const isEtedLeader = userRole === 'lider_eted' || userRole === 'obreiro_eted' || isAluno

  if (isAluno) {
    const admin = createAdminClient()
    const studentSchoolIds = preview?.schoolId
      ? [preview.schoolId]
      : await getStudentSchoolIds(admin, orgId, user?.id ?? '', user?.email ?? null)

    const [{ data: announcementsRaw }, { data: schoolEventsRaw }, { data: baseEventsRaw }] = await Promise.all([
      admin
        .from('base_announcements')
        .select('id, title, body, pinned, category, image_url, image_focal_x, image_focal_y, image_zoom, link_url, link_label, visible_to_roles, expires_at, publish_at, author_name, created_at')
        .eq('organization_id', orgId)
        .or(`expires_at.is.null,expires_at.gte.${today}`)
        .order('pinned', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(20),
      studentSchoolIds.length > 0
        ? admin
          .from('school_calendar_events')
          .select('id, title, starts_at')
          .in('school_id', studentSchoolIds)
          .eq('visible_to_students', true)
          .gte('starts_at', today)
          .order('starts_at', { ascending: true })
          .limit(5)
        : Promise.resolve({ data: [] as Array<{ id: string; title: string; starts_at: string }> }),
      admin
        .from('base_calendar_events')
        .select('id, title, starts_on, visible_to_roles')
        .eq('organization_id', orgId)
        .gte('starts_on', today.slice(0, 10))
        .order('starts_on', { ascending: true })
        .limit(20),
    ])

    const isPublished = (publishAt: string | null) => !publishAt || new Date(publishAt).getTime() <= Date.now()

    const announcements: AnnouncementListItem[] = ((announcementsRaw ?? []) as Array<
      AnnouncementListItem & { visible_to_roles: string[] | null; publish_at: string | null }
    >)
      .filter(a => matchesAudience('aluno', a.visible_to_roles) && isPublished(a.publish_at))
      .slice(0, 3)

    const baseEvents = ((baseEventsRaw ?? []) as Array<{ id: string; title: string; starts_on: string; visible_to_roles: string[] | null }>)
      .filter(e => matchesAudience('aluno', e.visible_to_roles))
      .map(e => ({ id: e.id, title: e.title, date: new Date(`${e.starts_on}T12:00:00`) }))

    const schoolEvents = ((schoolEventsRaw ?? []) as Array<{ id: string; title: string; starts_at: string }>)
      .map(e => ({ id: e.id, title: e.title, date: new Date(e.starts_at) }))

    const upcomingEvents = [...schoolEvents, ...baseEvents]
      .sort((a, b) => a.date.getTime() - b.date.getTime())
      .slice(0, 5)

    return (
      <>
        <Header title="Início" />
        <main className="p-4 md:p-6 space-y-5 overflow-y-auto flex-1">
          <HomeTopRow
            carousel={announcements.length > 0 ? <AnnouncementCarousel announcements={announcements} fillHeight /> : null}
            summary={(
              <SectionCard title="Próximos eventos" href={`/${slug}/calendario`} linkLabel="Ver calendário">
                {upcomingEvents.length === 0 ? (
                  <EmptyState icon={CalendarDays} label="Nenhum evento agendado" />
                ) : (
                  <div className="space-y-3">
                    {upcomingEvents.map(e => (
                      <div key={e.id} className="flex items-center gap-3">
                        <div className="shrink-0 w-11 text-center bg-brand-50 rounded-lg py-1">
                          <p className="text-[10px] uppercase text-brand-500 font-semibold leading-none">
                            {e.date.toLocaleDateString('pt-BR', { month: 'short', timeZone: 'America/Sao_Paulo' }).replace('.', '')}
                          </p>
                          <p className="text-base font-bold text-brand-700 leading-tight">
                            {e.date.toLocaleDateString('pt-BR', { day: '2-digit', timeZone: 'America/Sao_Paulo' })}
                          </p>
                        </div>
                        <p className="text-sm text-gray-700">{e.title}</p>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            )}
          />

          <VerseOfDayCard verse={verse} />

          {!preview && (
            <StudentStaffRequestSlot slug={slug} orgId={orgId} userId={user?.id ?? ''} email={user?.email ?? null} />
          )}

          <PersonalAccountCard slug={slug} orgId={orgId} userId={user?.id ?? ''} laundryEnabled={laundryEnabled} />
        </main>
      </>
    )
  }

  if (isAssociado) {
    const admin = createAdminClient()
    const [{ count: myReservations }, { data: announcementsRaw }] = await Promise.all([
      supabase.from('reservations')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('requested_by', user?.id ?? ''),
      admin.from('base_announcements')
        .select('id, title, body, pinned, category, image_url, image_focal_x, image_focal_y, image_zoom, link_url, link_label, visible_to_roles, expires_at, publish_at, author_name, created_at')
        .eq('organization_id', orgId)
        .or(`expires_at.is.null,expires_at.gte.${today}`)
        .order('pinned', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(20),
    ])

    const isPublished = (publishAt: string | null) => !publishAt || new Date(publishAt).getTime() <= Date.now()
    const announcements: AnnouncementListItem[] = ((announcementsRaw ?? []) as Array<
      AnnouncementListItem & { visible_to_roles: string[] | null; publish_at: string | null }
    >)
      .filter(a => matchesAudience('associado', a.visible_to_roles) && isPublished(a.publish_at))
      .slice(0, 3)

    return (
      <>
        <Header title="Início" />
        <main className="p-4 md:p-6 space-y-5 overflow-y-auto flex-1">
          <HomeTopRow
            carousel={announcements.length > 0 ? <AnnouncementCarousel announcements={announcements} fillHeight /> : null}
            summary={(
              <StatSummary>
                <StatCard label="Reservas" value={myReservations ?? 0} icon={Home} href={`/${slug}/reservas`} color="orange" />
              </StatSummary>
            )}
          />

          <VerseOfDayCard verse={verse} />

          <PersonalAccountCard slug={slug} orgId={orgId} userId={user?.id ?? ''} laundryEnabled={laundryEnabled} />
        </main>
      </>
    )
  }

  // ── Áreas acumuladas (ministérios/escolas) ──────────────────
  // Quem lidera/serve em mais de um ministério ou escola ganha uma aba por
  // área; papéis com painel próprio (gestão, DH, hospitalidade...) ganham a
  // aba "principal" + as abas das áreas que acumulam.
  const sbAreas = createAdminClient()
  // Anúncios independem de myAreas/areaItems — roda em paralelo, não depois.
  const [myAreas, { data: homeAnnouncementsRaw }] = await Promise.all([
    getMyAreas({ orgId, userId: user?.id ?? '', role: userRole, preview }),
    sbAreas.from('base_announcements')
      .select('id, title, body, pinned, category, image_url, image_focal_x, image_focal_y, image_zoom, link_url, link_label, visible_to_roles, expires_at, publish_at, author_name, created_at')
      .eq('organization_id', orgId)
      .or(`expires_at.is.null,expires_at.gte.${today}`)
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(20),
  ])
  const areaItems = await buildAreaTabs({
    supabase, sbAdmin: sbAreas, slug, orgId, userId: user?.id ?? '', areas: myAreas, laundryEnabled,
  })

  // Mesmo filtro de público-alvo que a Início do aluno já usa — só que
  // aqui vale pra QUALQUER papel com painel próprio (hospitalidade,
  // cozinha, secretaria, DH, gestão...), que antes não viam anúncio
  // nenhum aqui, nem quando o anúncio era marcado como "todos".
  //
  // Quem acumula ministério/escola (myAreas) também conta como audiência
  // "obreiro"/"líder" daquela área, mesmo com outro papel principal — ex.:
  // um DH que também serve numa banda é "obreiro" pra fins de anúncio,
  // então um aviso voltado a obreiro/líder precisa aparecer pra ele aqui
  // também, não só pra quem tem obreiro_ministerio/lider_ministerio como
  // papel principal.
  const areaAudienceRoles = [
    ...(myAreas.ministries.length > 0 || myAreas.schools.length > 0 ? ['obreiro'] : []),
    ...(myAreas.ministries.some(m => m.link === 'lider') || myAreas.schools.some(s => s.link === 'lider') ? ['lider'] : []),
  ]
  const isHomeAnnouncementPublished = (publishAt: string | null) => !publishAt || new Date(publishAt).getTime() <= Date.now()
  const homeAnnouncements: AnnouncementListItem[] = ((homeAnnouncementsRaw ?? []) as Array<
    AnnouncementListItem & { visible_to_roles: string[] | null; publish_at: string | null }
  >)
    // Gestão vê todos os anúncios da base (mesmo os publicados só pra outros
    // públicos), cada um com "Visível para: …" pra saber quem mais está vendo.
    .filter(a =>
      (isManagement || matchesAudience(userRole, a.visible_to_roles) || areaAudienceRoles.some(r => matchesAudience(r, a.visible_to_roles)))
      && isHomeAnnouncementPublished(a.publish_at))
    .slice(0, 3)
    .map(a => (isManagement ? { ...a, audienceLabel: formatAudience(a.visible_to_roles) } : a))

  const renderHome = (principal: { label: string; summary?: React.ReactNode; content: React.ReactNode } | null) => {
    const items = [
      ...(principal ? [{
        tab: { key: 'geral', label: principal.label, kind: 'principal' as const },
        hero: null as React.ReactNode,
        summary: principal.summary ?? null,
        panel: <Fragment key="geral">{principal.content}</Fragment>,
      }] : []),
      ...areaItems,
    ]
    return (
      <>
        <Header title="Início" />
        <main className="p-4 md:p-6 space-y-5 overflow-y-auto flex-1">
          {/* Questionário trimestral dos líderes (lib/research): só aparece
              para quem ainda não respondeu; não segura o resto da tela. */}
          {user && (
            <Suspense fallback={null}>
              <SusPrompt slug={slug} ctx={{ userId: user.id, orgId, role: userRole, preview }} />
            </Suspense>
          )}
          {/* Faixa da área ativa (AreaHero) sempre no topo — antes dos
              anúncios e do versículo — mesma posição em qualquer perfil,
              acompanhando a aba selecionada. */}
          <AreaTabs
            tabs={items.map(i => i.tab)}
            heroes={items.map(i => i.hero)}
            // Sem aba nenhuma (papel sem painel próprio e sem área): o resumo
            // vira o "Minha conta", senão a pessoa não teria nada ao lado do banner.
            summaries={items.length > 0
              ? items.map(i => (i.summary ? <Fragment key={i.tab.key}>{i.summary}</Fragment> : null))
              : [<PersonalAccountCard key="conta" slug={slug} orgId={orgId} userId={user?.id ?? ''} laundryEnabled={laundryEnabled} />]}
            panels={items.map(i => i.panel)}
            initialKey={initialArea}
            announcements={homeAnnouncements.length > 0 ? <AnnouncementCarousel announcements={homeAnnouncements} fillHeight /> : null}
          >
            <VerseOfDayCard verse={verse} />
          </AreaTabs>
          {/* Sem "principal" é só área (ministério/escola) — cada painel já
              traz o próprio "Minha conta" na posição certa (antes do
              calendário). Com "principal", o painel não inclui isso, então
              cobre aqui embaixo, fora das abas, pra ficar visível sempre. */}
          {principal && <PersonalAccountCard slug={slug} orgId={orgId} userId={user?.id ?? ''} laundryEnabled={laundryEnabled} />}
        </main>
      </>
    )
  }

  const etedSchoolIds = myAreas.schools.map(s => s.id)
  const etedSchoolNames = myAreas.schools.map(s => s.name)

  if (isHospitalidade) {
    const hospitalityDepts = myDepts.length > 0 ? myDepts : ['hospitalidade']
    const todayDate = today.slice(0, 10)
    const [{ count: pendingReservations }, { count: approvedRooms }, { count: serviceRequests }, { data: allocationsRaw }] = await Promise.all([
      // Todo pedido pendente (espaço e quarto) — a hospitalidade gerencia os dois.
      supabase.from('reservations')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('status', 'pendente'),
      supabase.from('reservations')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('type', 'quarto')
        .eq('status', 'aprovada')
        .gte('starts_at', new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0]),
      supabase.from('service_requests')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .in('target_department', hospitalityDepts)
        .in('status', ['pendente', 'em_analise']),
      // Mesma definição de "hospedado hoje" usada em hospedagem/page.tsx: alocação
      // confirmada/com check-in feito, cuja janela [check_in, check_out) cobre hoje.
      supabase.from('room_allocations')
        .select('guest_type, check_in, check_out')
        .eq('organization_id', orgId)
        .in('status', ['confirmada', 'checkin']),
    ])

    const GUEST_TYPE_LABELS: Record<string, string> = {
      obreiro: 'Obreiros', aluno: 'Alunos', visitante: 'Visitantes', missionario: 'Missionários', convidado: 'Convidados',
    }
    const activeAllocs = (allocationsRaw ?? []).filter(a => a.check_in <= todayDate && a.check_out > todayDate)
    const byGuestType = new Map<string, number>()
    for (const a of activeAllocs) byGuestType.set(a.guest_type, (byGuestType.get(a.guest_type) ?? 0) + 1)
    const guestTypeRows = [...byGuestType.entries()].sort((a, b) => b[1] - a[1])

    return renderHome({
      label: 'Hospitalidade',
      summary: (
        <StatSummary subtitle="Hospitalidade">
          <StatCard label="Reservas pendentes" value={pendingReservations ?? 0} icon={Home} href={`/${slug}/reservas`} color="orange" />
          <StatCard label="Hospedagens do mês" value={approvedRooms ?? 0} icon={CalendarDays} href={`/${slug}/reservas?tab=quartos`} color="green" />
          <StatCard label="Solicitações" value={serviceRequests ?? 0} icon={AlertTriangle} href={`/${slug}/pendentes`} color="pink" />
        </StatSummary>
      ),
      content: (
        <>
          <SectionCard title="Hospedados agora" badge={activeAllocs.length} href={`/${slug}/hospedagem`} linkLabel="Ver hospedagem">
            {activeAllocs.length === 0 ? (
              <EmptyState icon={Home} label="Ninguém hospedado no momento" />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {guestTypeRows.map(([type, count]) => (
                  <div key={type} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
                    <span className="text-sm text-gray-600">{GUEST_TYPE_LABELS[type] ?? type}</span>
                    <span className="text-sm font-bold text-gray-900">{count}</span>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </>
      ),
    })
  }

  if (isLiderMinisterio || isObreiroMinisterio) {
    if (areaItems.length > 0) return renderHome(null)

    // Papel de ministério mas ainda sem nenhum ministério vinculado.
    const [{ count: myRequests }, { count: myReservations }] = await Promise.all([
      supabase.from('service_requests')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('requester_id', user?.id ?? '')
        .in('status', ['pendente', 'em_analise']),
      supabase.from('reservations')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('requested_by', user?.id ?? ''),
    ])

    return renderHome({
      label: 'Ministério',
      summary: (
        <StatSummary>
          <StatCard label="Solicitações" value={myRequests ?? 0} icon={AlertTriangle} href={`/${slug}/pendentes`} color="pink" />
          <StatCard label="Reservas" value={myReservations ?? 0} icon={Home} href={`/${slug}/reservas`} color="orange" />
        </StatSummary>
      ),
      content: (
        <SectionCard title="Ministério" href={`/${slug}/ministerios`} linkLabel="Ver ministérios">
          <EmptyState icon={Music} label="Você ainda não está vinculado a nenhum ministério" />
        </SectionCard>
      ),
    })
  }

  if (isSecretaria || isCozinha) {
    const scopedDepartments = myDepts.length > 0
      ? myDepts
      : isSecretaria
        ? ['secretaria']
        : ['no-match']

    const { count: serviceRequests } = await supabase.from('service_requests')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .in('target_department', scopedDepartments)
        .in('status', ['pendente', 'em_analise'])

    return renderHome({
      label: isSecretaria ? 'Secretaria' : 'Cozinha',
      summary: (
        <StatSummary subtitle={isSecretaria ? 'Secretaria' : 'Cozinha'}>
          <StatCard label="Solicitações da área" value={serviceRequests ?? 0} icon={AlertTriangle} href={`/${slug}/pendentes`} color="pink" />
        </StatSummary>
      ),
      content: (
        <>
          <SectionCard
            title={isSecretaria ? 'Secretaria' : 'Cozinha'}
            href={isCozinha ? `/${slug}/cozinha` : undefined}
            linkLabel={isCozinha ? 'Abrir cozinha' : undefined}
          >
            <EmptyState
              icon={LayoutDashboard}
              label={scopedDepartments[0] === 'no-match'
                ? 'Nenhum departamento foi vinculado a este papel ainda'
                : `Escopo: ${scopedDepartments.join(', ')}`}
            />
          </SectionCard>
        </>
      ),
    })
  }

  if (userRole === 'dh') {
    const sbDH = createAdminClient()
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString()

    const [
      { count: pendingStudentInterests },
      { count: pendingStaffInterests },
      { count: formsAwaiting },
      { count: staffFormsAwaiting },
      { count: refsAwaiting },
      { count: staffToFinalize },
      { count: urgentNoResponse },
      { count: upcomingVisitors },
      openProcesses,
    ] = await Promise.all([
      sbDH.from('school_interest_forms')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .not('status', 'in', FINALIZED_INSCRICAO_FILTER),
      sbDH.from('staff_interest_forms')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .not('status', 'in', FINALIZED_INSCRICAO_FILTER),
      sbDH.from('school_interest_forms')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('status', 'formulario_enviado'),
      sbDH.from('staff_interest_forms')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('status', 'formulario_enviado'),
      sbDH.from('reference_forms')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('status', 'pendente'),
      sbDH.from('staff_applications')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('status', 'em_analise'),
      sbDH.from('school_interest_forms')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('status', 'pendente')
        .lt('created_at', threeDaysAgo),
      sbDH.from('reservations')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', orgId)
        .eq('status', 'aprovada')
        .gte('starts_at', today),
      getOpenProcesses(orgId, slug),
    ])

    const totalPipeline = (pendingStudentInterests ?? 0) + (pendingStaffInterests ?? 0)
    const totalForms = (formsAwaiting ?? 0) + (staffFormsAwaiting ?? 0)

    return renderHome({
      label: 'Gestão de Pessoas',
      summary: (
        <StatSummary subtitle="Departamento Humano — Gestão de Pessoas">
          <StatCard label="Inscrições ativas" value={totalPipeline} icon={Users} href={`/${slug}/inscricoes`} color="blue" />
          <StatCard label="Aguardando formulário" value={totalForms} icon={ClipboardList} href={`/${slug}/inscricoes`} color="orange" />
          <StatCard label="Obreiros p/ finalizar" value={staffToFinalize ?? 0} icon={Briefcase} href={`/${slug}/inscricoes?tab=obreiro`} color="purple" />
          <StatCard label="Referências pendentes" value={refsAwaiting ?? 0} icon={MessageSquare} href={`/${slug}/inscricoes`} color="pink" />
        </StatSummary>
      ),
      content: (
        <>

          {/* Processos em andamento (pedidos/transferências de obreiro) — sempre visível pro DH */}
          <ProcessosCard slug={slug} items={openProcesses} />

          {/* Alertas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(urgentNoResponse ?? 0) > 0 && (
              <Link href={`/${slug}/inscricoes`} className="group flex items-center gap-3 bg-red-50 border border-red-200 rounded-xl p-4 transition-all hover:shadow-md hover:-translate-y-0.5">
                <AlertTriangle size={20} className="text-red-500 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-red-800">{urgentNoResponse} inscrição(ões) sem resposta há +3 dias</p>
                  <p className="text-xs text-red-600 mt-0.5">Verificar e dar andamento</p>
                </div>
              </Link>
            )}
            {(upcomingVisitors ?? 0) > 0 && (
              <Link href={`/${slug}/reservas`} className="group flex items-center gap-3 bg-blue-50 border border-blue-200 rounded-xl p-4 transition-all hover:shadow-md hover:-translate-y-0.5">
                <BedDouble size={20} className="text-blue-500 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-blue-800">{upcomingVisitors} chegada(s) prevista(s)</p>
                  <p className="text-xs text-blue-600 mt-0.5">Reservas aprovadas a partir de hoje</p>
                </div>
              </Link>
            )}
          </div>

          {/* Quick links */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Link href={`/${slug}/inscricoes`} className="group bg-white rounded-xl border border-gray-200 p-4 text-center transition-all hover:shadow-md hover:-translate-y-0.5">
              <GraduationCap size={20} className="text-brand-500 mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-gray-700 group-hover:text-brand-600">Inscrições</p>
            </Link>
            <Link href={`/${slug}/pessoas?tab=obreiros`} className="group bg-white rounded-xl border border-gray-200 p-4 text-center transition-all hover:shadow-md hover:-translate-y-0.5">
              <Briefcase size={20} className="text-brand-500 mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-gray-700 group-hover:text-brand-600">Obreiros</p>
            </Link>
            <Link href={`/${slug}/pessoas`} className="group bg-white rounded-xl border border-gray-200 p-4 text-center transition-all hover:shadow-md hover:-translate-y-0.5">
              <Users size={20} className="text-brand-500 mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-gray-700 group-hover:text-brand-600">Pessoas</p>
            </Link>
            <Link href={`/${slug}/presenca`} className="group bg-white rounded-xl border border-gray-200 p-4 text-center transition-all hover:shadow-md hover:-translate-y-0.5">
              <CheckCircle2 size={20} className="text-brand-500 mx-auto mb-1.5" />
              <p className="text-xs font-semibold text-gray-700 group-hover:text-brand-600">Presença</p>
            </Link>
          </div>
        </>
      ),
    })
  }

  if (isEtedLeader) {
    if (areaItems.length > 0) return renderHome(null)

    // Papel de escola mas ainda sem nenhuma escola vinculada.
    return renderHome({
      label: 'Escola',
      content: (
        <SectionCard title="Escola" href={`/${slug}/escolas`} linkLabel="Ver escolas">
          <EmptyState icon={BookOpen} label="Você ainda não está vinculado a nenhuma escola" />
        </SectionCard>
      ),
    })
  }

  // Papéis sem painel próprio: só as áreas acumuladas (se houver) + Minha conta.
  if (!isManagement) return renderHome(null)

  // ── Main queries ────────────────────────────────────────────
  const sbAdmin = createAdminClient()

  const [
    { count: peopleCount },
    { count: staffCount },
    { count: studentCount },
    { count: schoolCount },
    { count: ministryCount },
    { count: pendingInterests },
    { count: pendingStaffApps },
    { count: pendingStudentApps },
    { count: pendingMinistryReqs },
    { count: pendingServiceReqs },
    { data: pendingMealRows },
    { count: pendingReservations },
    { data: activeClasses },
    { data: financeiro },
    openProcesses,
    { data: presenceRows },
  ] = await Promise.all([
    supabase.from('people').select('*', { count: 'exact', head: true }).eq('organization_id', orgId),
    supabase.from('staff_profiles').select('*', { count: 'exact', head: true }).eq('organization_id', orgId).eq('active', true),
    supabase.from('student_profiles').select('*', { count: 'exact', head: true }).eq('organization_id', orgId).eq('active', true),
    supabase.from('schools').select('*', { count: 'exact', head: true }).eq('organization_id', orgId).eq('active', true).neq('school_type', 'evento'),
    supabase.from('ministries').select('*', { count: 'exact', head: true }).eq('organization_id', orgId).eq('active', true),
    sbAdmin.from('school_interest_forms').select('*', { count: 'exact', head: true }).eq('organization_id', orgId).not('status', 'in', FINALIZED_INSCRICAO_FILTER),
    supabase.from('staff_applications').select('*', { count: 'exact', head: true }).eq('organization_id', orgId).in('status', ['pendente', 'em_analise']),
    supabase.from('student_applications').select('*', { count: 'exact', head: true }).eq('organization_id', orgId).in('status', ['pendente', 'em_analise']),
    supabase.from('ministry_pending_requests').select('*', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', 'pendente'),
    supabase.from('service_requests').select('*', { count: 'exact', head: true }).eq('organization_id', orgId).in('status', ['pendente', 'em_analise']),
    sbAdmin.from('kitchen_meal_consumers').select('purchase_group_id').eq('organization_id', orgId).eq('payment_status', 'pending'),
    sbAdmin.from('reservations').select('*', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', 'pendente'),
    supabase
      .from('school_classes')
      .select('id, school_id, name, year, semester, starts_at, ends_at, max_students, schools!inner(name, organization_id, school_type)')
      .eq('schools.organization_id', orgId)
      .neq('schools.school_type', 'evento')
      .gte('ends_at', today)
      .order('starts_at', { ascending: true })
      .limit(5),
    (() => {
      const d = new Date(); d.setMonth(d.getMonth() - 5)
      return supabase
        .from('financial_transactions')
        .select('amount, type, date')
        .eq('organization_id', orgId)
        .is('cash_scope_id', null)
        .gte('date', new Date(d.getFullYear(), d.getMonth(), 1).toISOString().split('T')[0])
    })(),
    getOpenProcesses(orgId, slug),
    // Presença atual (tabela pode não existir em base sem a migration).
    sbAdmin
      .from('person_presence')
      .select('people(full_name)')
      .eq('organization_id', orgId)
      .is('checked_out_at', null)
      .order('checked_in_at', { ascending: false })
      .limit(12)
      .then(r => r, () => ({ data: null })),
  ])

  type PresenceRow = { people: unknown }
  const presentNow = (presenceRows ?? []) as PresenceRow[]

  const pendingMeals = new Set((pendingMealRows ?? []).map((r: { purchase_group_id: string }) => r.purchase_group_id)).size

  // ── Financial summary ───────────────────────────────────────
  type Lancamento = { amount: number; type: string; date: string }
  const lancamentos: Lancamento[] = financeiro ?? []
  const curMonthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0]
  const curMonthLanc = lancamentos.filter(l => l.date >= curMonthStart)
  const receitas = curMonthLanc.filter(l => l.type === 'income').reduce((s, l) => s + (l.amount ?? 0), 0)
  const despesas = curMonthLanc.filter(l => l.type === 'expense').reduce((s, l) => s + (l.amount ?? 0), 0)
  const saldo = receitas - despesas
  const temFinanceiro = lancamentos.length > 0

  // Dados mensais para o gráfico de barras (últimos 6 meses)
  const MONTH_NAMES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
  const financeByMonth: { month: string; income: number; expense: number }[] = []
  for (let i = 5; i >= 0; i--) {
    const d = new Date(); d.setMonth(d.getMonth() - i)
    const y = d.getFullYear(), m = d.getMonth()
    const start = `${y}-${String(m + 1).padStart(2, '0')}-01`
    const nextM = m === 11 ? `${y + 1}-01-01` : `${y}-${String(m + 2).padStart(2, '0')}-01`
    const monthLanc = lancamentos.filter(l => l.date >= start && l.date < nextM)
    financeByMonth.push({
      month: MONTH_NAMES[m],
      income: monthLanc.filter(l => l.type === 'income').reduce((s, l) => s + (l.amount ?? 0), 0),
      expense: monthLanc.filter(l => l.type === 'expense').reduce((s, l) => s + (l.amount ?? 0), 0),
    })
  }

  const totalPending = (pendingInterests ?? 0) + (pendingStaffApps ?? 0) + (pendingStudentApps ?? 0)
    + (pendingMinistryReqs ?? 0) + (pendingServiceReqs ?? 0) + pendingMeals + (pendingReservations ?? 0)

  // Donut chart title (scope label)
  const chartScope = isEtedLeader
    ? etedSchoolNames.length > 0 ? etedSchoolNames.join(', ') : 'Sua escola'
    : org?.name ?? 'Base'

  return renderHome({
    label: 'Visão geral',
    // Obreiros primeiro: é o número que a liderança mais acompanha (e o 1º
    // quadrado ganha destaque — ocupa 2 colunas quando a contagem é ímpar).
    summary: (
      <StatSummary subtitle={org?.name ?? undefined}>
        <StatCard label="Obreiros" value={staffCount ?? 0} icon={Briefcase} href={`/${slug}/pessoas?tab=obreiros`} color="green" />
        <StatCard label="Alunos" value={studentCount ?? 0} icon={GraduationCap} href={`/${slug}/pessoas`} color="purple" />
        <StatCard label="Pessoas" value={peopleCount ?? 0} icon={Users} href={`/${slug}/pessoas`} color="blue" />
        <StatCard label="Escolas" value={schoolCount ?? 0} icon={BookOpen} href={`/${slug}/escolas`} color="orange" />
        <StatCard label="Ministérios" value={ministryCount ?? 0} icon={Music} href={`/${slug}/ministerios`} color="pink" />
      </StatSummary>
    ),
    content: (
      <>

        {/* ── Alerta de pendências ────────────────────── */}
        {totalPending > 0 && (
          <Link
            href={`/${slug}/pendentes`}
            className="flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 hover:bg-amber-100 transition-colors"
          >
            <AlertTriangle className="size-5 text-amber-500 flex-shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-amber-800">
                {totalPending} {totalPending === 1 ? 'item pendente' : 'itens pendentes'} aguardando sua atenção
              </p>
              <p className="text-xs text-amber-600 mt-0.5">
                {[
                  pendingInterests ? `${pendingInterests} interesse${(pendingInterests ?? 0) > 1 ? 's' : ''} de inscrição` : null,
                  pendingStaffApps ? `${pendingStaffApps} candidatura${(pendingStaffApps ?? 0) > 1 ? 's' : ''} de obreiro` : null,
                  pendingStudentApps ? `${pendingStudentApps} inscrição${(pendingStudentApps ?? 0) > 1 ? 'ões' : ''} de escola` : null,
                  pendingMinistryReqs ? `${pendingMinistryReqs} pedido${(pendingMinistryReqs ?? 0) > 1 ? 's' : ''} de ministério` : null,
                  pendingServiceReqs ? `${pendingServiceReqs} solicitação${(pendingServiceReqs ?? 0) > 1 ? 'ões' : ''} de serviço` : null,
                  pendingMeals ? `${pendingMeals} refeição${pendingMeals > 1 ? 'ões' : ''} pendente${pendingMeals > 1 ? 's' : ''}` : null,
                  pendingReservations ? `${pendingReservations} reserva${(pendingReservations ?? 0) > 1 ? 's' : ''} pendente${(pendingReservations ?? 0) > 1 ? 's' : ''}` : null,
                ].filter(Boolean).join(' · ')}
              </p>
            </div>
            <span className="text-amber-500 text-lg">→</span>
          </Link>
        )}

        {/* ── Processos em andamento (pedidos/transferências de obreiro) ── */}
        <ProcessosCard slug={slug} items={openProcesses} />

        {/* ── Grid principal ──────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-4">

          {/* Pendências detalhadas */}
          <SectionCard title="Pendências" badge={totalPending} href={`/${slug}/pendentes`} linkLabel="Ver todas">
            {totalPending === 0 ? (
              <EmptyState icon={CheckCircle2} label="Nenhuma pendência" />
            ) : (
              <div className="space-y-1">
                {(pendingInterests ?? 0) > 0 && (
                  <PendingRow icon={ClipboardList} label="Interesses de inscrição" count={pendingInterests ?? 0} href={`/${slug}/inscricoes`} />
                )}
                {(pendingStaffApps ?? 0) > 0 && (
                  <PendingRow icon={Briefcase} label="Candidaturas de obreiro" count={pendingStaffApps ?? 0} href={`/${slug}/pendentes`} />
                )}
                {(pendingStudentApps ?? 0) > 0 && (
                  <PendingRow icon={GraduationCap} label="Inscrições de escola" count={pendingStudentApps ?? 0} href={`/${slug}/inscricoes`} />
                )}
                {(pendingMinistryReqs ?? 0) > 0 && (
                  <PendingRow icon={MessageSquare} label="Pedidos de ministério" count={pendingMinistryReqs ?? 0} href={`/${slug}/pendentes`} />
                )}
                {(pendingServiceReqs ?? 0) > 0 && (
                  <PendingRow icon={Wrench} label="Solicitações de serviço" count={pendingServiceReqs ?? 0} href={`/${slug}/pendentes`} />
                )}
                {pendingMeals > 0 && (
                  <PendingRow icon={UtensilsCrossed} label="Refeições sem pagamento" count={pendingMeals} href={`/${slug}/pendentes`} />
                )}
                {(pendingReservations ?? 0) > 0 && (
                  <PendingRow icon={BedDouble} label="Reservas pendentes" count={pendingReservations ?? 0} href={`/${slug}/reservas`} />
                )}
              </div>
            )}
          </SectionCard>

          {/* Turmas ativas */}
          <SectionCard title="Turmas ativas" href={`/${slug}/escolas`} linkLabel="Ver escolas">
            {!activeClasses || activeClasses.length === 0 ? (
              <EmptyState icon={BookOpen} label="Nenhuma turma ativa" />
            ) : (
              <div className="divide-y divide-gray-100">
                {activeClasses.map((c) => {
                  const school = c.schools as unknown as { name: string }
                  const start = c.starts_at
                    ? new Date(c.starts_at).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })
                    : null
                  const end = c.ends_at
                    ? new Date(c.ends_at).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' })
                    : null
                  return (
                    <Link key={c.id} href={`/${slug}/escolas/${c.school_id}/turmas/${c.id}`}
                      className="flex items-start justify-between py-2.5 px-2 -mx-2 rounded-lg hover:bg-brand-50 transition-colors group">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-800 group-hover:text-brand-700 transition-colors truncate">{school?.name}</p>
                        <p className="text-xs text-gray-400 mt-0.5">
                          {c.name}{start && end && ` · ${start} – ${end}`}
                        </p>
                      </div>
                      <span className="ml-2 shrink-0 text-xs bg-green-50 text-green-700 border border-green-100 px-2 py-0.5 rounded-full font-medium">
                        ativa
                      </span>
                    </Link>
                  )
                })}
              </div>
            )}
          </SectionCard>

          {/* Na base agora */}
          <SectionCard title="Na base agora" badge={presentNow.length} href={`/${slug}/presenca`} linkLabel="Ver presença">
            {presentNow.length === 0 ? (
              <EmptyState icon={Home} label="Ninguém registrado na base" />
            ) : (
              <div className="flex flex-wrap gap-2">
                {presentNow.map((p, i) => {
                  const ppl = p.people as { full_name?: string } | null
                  const name = ppl?.full_name ?? '—'
                  const initials = name.split(' ').slice(0, 2).map((n: string) => n[0]?.toUpperCase() ?? '').join('')
                  return (
                    <div key={i} title={name} className="flex items-center gap-1.5 bg-green-50 border border-green-100 rounded-full px-2.5 py-1">
                      <div className="w-5 h-5 rounded-full bg-green-200 text-green-800 flex items-center justify-center text-xs font-bold flex-shrink-0">
                        {initials}
                      </div>
                      <span className="text-xs text-green-800 font-medium max-w-[90px] truncate">{name.split(' ')[0]}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </SectionCard>

          {/* Situação financeira */}
          <SectionCard
            title={`Financeiro — ${new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}`}
            href={`/${slug}/financeiro`}
            linkLabel="Ver tudo"
          >
            {!temFinanceiro ? (
              <EmptyState icon={Wallet} label="Nenhum lançamento neste mês" />
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-green-50">
                  <div className="flex items-center gap-2">
                    <span className="text-green-600 font-bold">↑</span>
                    <span className="text-sm text-green-700 font-medium">Receitas</span>
                  </div>
                  <span className="text-sm font-bold text-green-700">{fmt(receitas)}</span>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-red-50">
                  <div className="flex items-center gap-2">
                    <span className="text-red-500 font-bold">↓</span>
                    <span className="text-sm text-red-600 font-medium">Despesas</span>
                  </div>
                  <span className="text-sm font-bold text-red-600">{fmt(despesas)}</span>
                </div>
                <div className={`flex items-center justify-between p-2.5 rounded-lg border ${saldo >= 0 ? 'bg-brand-50 border-brand-100' : 'bg-red-50 border-red-100'}`}>
                  <div className="flex items-center gap-2">
                    <span className={`font-bold ${saldo >= 0 ? 'text-brand-600' : 'text-red-500'}`}>=</span>
                    <span className={`text-sm font-semibold ${saldo >= 0 ? 'text-brand-700' : 'text-red-600'}`}>Saldo</span>
                  </div>
                  <span className={`text-sm font-bold ${saldo >= 0 ? 'text-brand-700' : 'text-red-600'}`}>{fmt(saldo)}</span>
                </div>
              </div>
            )}
          </SectionCard>

        </div>

        {/* ── Gráficos ────────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Gráfico pesado (todas as pessoas + histórico de status): chega por
              streaming depois do resto do painel, que já aparece na hora. */}
          <Suspense fallback={<PeopleChartSkeleton />}>
            <PeopleChartCard
              slug={slug} orgId={orgId} chartScope={chartScope}
              isEtedLeader={isEtedLeader} etedSchoolIds={etedSchoolIds}
            />
          </Suspense>

          <SectionCard
            title="Financeiro — últimos 6 meses"
            href={`/${slug}/financeiro`}
            linkLabel="Ver detalhes"
          >
            {financeByMonth.every(m => m.income === 0 && m.expense === 0) ? (
              <EmptyState icon={Wallet} label="Nenhum lançamento nos últimos 6 meses" />
            ) : (
              <FinancialMiniChart data={financeByMonth} />
            )}
          </SectionCard>
        </div>
      </>
    ),
  })
}

// ── Sub-components ─────────────────────────────────────────

function PendingRow({ icon: Icon, label, count, href }: { icon: LucideIcon; label: string; count: number; href: string }) {
  return (
    <Link href={href} className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-red-50 transition-colors group">
      <div className="flex items-center gap-2">
        <Icon className="size-4 text-gray-500 group-hover:text-red-600 transition-colors" />
        <span className="text-sm text-gray-700 group-hover:text-red-700 transition-colors">{label}</span>
      </div>
      <span className="text-xs font-bold bg-red-100 text-red-700 px-2 py-0.5 rounded-full">{count}</span>
    </Link>
  )
}


// ── Gráfico "Gerenciamento de pessoas" (streaming) ─────────────────────────
function PeopleChartSkeleton() {
  return <div className="h-[360px] rounded-xl border border-gray-200 bg-white shimmer" />
}

async function PeopleChartCard({ slug, orgId, chartScope, isEtedLeader, etedSchoolIds }: {
  slug: string
  orgId: string
  chartScope: string
  isEtedLeader: boolean
  etedSchoolIds: string[]
}) {
  const supabase = await createClient()
  const sbAdmin = createAdminClient()

  // ── Donut chart: interest forms (role-scoped) ───────────────
  const interestQuery = sbAdmin
    .from('school_interest_forms')
    .select('status')
    .eq('organization_id', orgId)
    .not('status', 'in', FINALIZED_INSCRICAO_FILTER)

  const scopedInterestQuery = isEtedLeader
    ? interestQuery.in('school_id', etedSchoolIds.length > 0 ? etedSchoolIds : ['no-match'])
    : interestQuery

  const { data: interestRaw } = await scopedInterestQuery

  const interestCounts: Record<string, number> = {}
  for (const row of interestRaw ?? []) {
    interestCounts[row.status] = (interestCounts[row.status] ?? 0) + 1
  }

  // Only pre-conversion statuses (converted people are already in person_status_history)
  const PRE_REGISTRATION_STATUSES = [
    { key: 'pendente',            label: 'Pré-inscrição pendente', color: '#F59E0B' },
    { key: 'formulario_enviado',  label: 'Formulário enviado',     color: '#3B82F6' },
    { key: 'em_contato',          label: 'Em contato',             color: '#8B5CF6' },
  ] as const

  const interestSegments = PRE_REGISTRATION_STATUSES.map(s => ({
    key: `pre_${s.key}`,
    label: s.label,
    value: interestCounts[s.key] ?? 0,
    color: s.color,
    group: 'Pré-inscrições',
  }))

  // ── Donut chart: person statuses (role-scoped) ──────────────
  // For lider_eted: only people enrolled in their school's classes
  // For others: all people in the org (latest status per person)
  const personStatusCounts: Record<string, number> = {}

  if (isEtedLeader && etedSchoolIds.length > 0) {
    // Get class_ids for their schools
    const { data: classes } = await supabase
      .from('school_classes')
      .select('id')
      .in('school_id', etedSchoolIds)

    const classIds = classes?.map(c => c.id) ?? []

    if (classIds.length > 0) {
      // Get person_ids enrolled in those classes
      const { data: enrolled } = await supabase
        .from('class_students')
        .select('person_id')
        .in('class_id', classIds)
        .eq('status', 'ativo')

      const personIds = [...new Set(enrolled?.map(e => e.person_id) ?? [])]

      if (personIds.length > 0) {
        const effectiveStatusByPerson = new Map<string, string>()

        // Latest status for each enrolled person
        const { data: statusRows } = await supabase
          .from('person_status_history')
          .select('person_id, status, started_at')
          .in('person_id', personIds)
          .order('started_at', { ascending: false })

        for (const row of statusRows ?? []) {
          if (!effectiveStatusByPerson.has(row.person_id)) {
            effectiveStatusByPerson.set(row.person_id, row.status)
          }
        }

        for (const personId of personIds) {
          const status = effectiveStatusByPerson.get(personId) ?? 'aluno'
          personStatusCounts[status] = (personStatusCounts[status] ?? 0) + 1
        }
      }
    }
  } else if (!isEtedLeader) {
    const { data: peopleRows } = await supabase
      .from('people')
      .select('id, source')
      .eq('organization_id', orgId)

    const personIds = (peopleRows ?? [])
      .filter(person => person.source !== 'pre_inscricao_publica')
      .map(person => person.id)

    const [studentProfilesResult, staffProfilesResult] = await Promise.all([
      supabase
        .from('student_profiles')
        .select('person_id')
        .eq('organization_id', orgId)
        .eq('active', true),
      supabase
        .from('staff_profiles')
        .select('person_id')
        .eq('organization_id', orgId)
        .eq('active', true),
    ])

    const studentPersonIds = new Set((studentProfilesResult.data ?? []).map(row => row.person_id))
    const staffPersonIds = new Set((staffProfilesResult.data ?? []).map(row => row.person_id))
    const effectiveStatusByPerson = new Map<string, string>()

    // All people in the org — latest status per person
    const { data: statusRows } = await supabase
      .from('person_status_history')
      .select('person_id, status, started_at')
      .in('person_id', personIds.length > 0 ? personIds : ['no-match'])
      .order('started_at', { ascending: false })

    for (const row of statusRows ?? []) {
      if (!effectiveStatusByPerson.has(row.person_id)) {
        effectiveStatusByPerson.set(row.person_id, row.status)
      }
    }

    for (const personId of personIds) {
      const status = staffPersonIds.has(personId)
        ? 'obreiro'
        : studentPersonIds.has(personId)
          ? 'aluno'
          : effectiveStatusByPerson.get(personId) ?? 'sem_status'

      personStatusCounts[status] = (personStatusCounts[status] ?? 0) + 1
    }
  }

  const personSegments = PERSON_STATUSES.map(s => ({
    key: s.key as string,
    label: s.label,
    value: personStatusCounts[s.key] ?? 0,
    color: s.color,
    group: 'Cadastrados',
  }))

  // Pré-inscrição (ainda não convertida) + pessoas cadastradas, na ordem de
  // importância pra liderança: quem está na base (obreiro, aluno…) primeiro,
  // depois o funil de inscrição, e "sem status"/"inativo" por último. O
  // gráfico começa às 12h nessa ordem, então obreiros abrem a rosca.
  const PEOPLE_CHART_ORDER = [
    'obreiro', 'aluno', 'voluntario', 'associado', 'candidato', 'visitante',
    'pre_formulario_enviado', 'pre_em_contato', 'pre_pendente',
    'sem_status', 'inativo',
  ]
  const combinedSegments = [...personSegments, ...interestSegments]
    .sort((a, b) => PEOPLE_CHART_ORDER.indexOf(a.key) - PEOPLE_CHART_ORDER.indexOf(b.key))

  return (
    <SectionCard
      title="Gerenciamento de pessoas"
      href={`/${slug}/pessoas`}
      linkLabel="Ver pessoas"
    >
      <p className="text-xs text-gray-400 mb-4">
        Escopo: <span className="font-medium text-gray-600">{chartScope}</span>
        {' · '}inclui pré-inscrições e cadastrados
      </p>
      {combinedSegments.every(s => s.value === 0) ? (
        <EmptyState icon={Users} label="Nenhuma pessoa registrada" />
      ) : (
        <CalloutDonutChart segments={combinedSegments} />
      )}
    </SectionCard>
  )
}
