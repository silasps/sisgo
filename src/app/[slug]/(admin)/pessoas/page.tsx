import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { Header } from '@/components/layout/Header'
import Link from '@/components/ui/PrefetchLink'
import { redirect } from 'next/navigation'
import { getRolePreview, previewViewerId } from '@/lib/role-preview'
import { Suspense } from 'react'
import { SCHOOL_APPLICATION_TYPES } from '@/lib/schools'
import { PESSOAS_ROLES, MANAGEMENT_ROLES, isOperationalManager } from '@/lib/auth/permissions'
import { SkTable } from '@/components/ui/Skeleton'
import { NovaPessoaButton } from './NovaPessoaButton'
import { PessoasList } from './PessoasList'
import { criarPreInscricaoManual, criarPreInscricaoObreiroManual } from '../inscricoes/actions'
import { getPreInscricaoScope } from '@/lib/school/preInscricaoScope'
import { loadStaffRoles } from '@/lib/staff/roleOptions'
import { Upload, BarChart3, ChevronRight } from 'lucide-react'
import { ClickableRow } from '@/components/ui/ClickableRow'

// Situação de vínculo de obreiro que não é só "ativo/inativo": afastamento,
// desligamento temporário (staff_leaves) e desligado (staff_terminations).
// Gestão continua vendo todo mundo na lista — o selo diz o porquê.
const LINK_BADGES = {
  afastamento: { label: 'Afastado', color: 'bg-amber-100 text-amber-800' },
  desligamento_temporario: { label: 'Desl. temporário', color: 'bg-orange-100 text-orange-800' },
  desligado: { label: 'Desligado', color: 'bg-red-50 text-red-700' },
} as const

async function loadLinkSituations(orgId: string, personIds: string[]) {
  const leaveKind = new Map<string, 'afastamento' | 'desligamento_temporario'>()
  const terminated = new Set<string>()
  if (personIds.length === 0) return { leaveKind, terminated }
  const db = createAdminClient()
  const [{ data: leaves }, { data: terms }] = await Promise.all([
    db.from('staff_leaves').select('person_id, kind').eq('organization_id', orgId).in('status', ['ativo', 'vencido']).in('person_id', personIds),
    db.from('staff_terminations').select('person_id').eq('organization_id', orgId).in('person_id', personIds),
  ])
  for (const l of leaves ?? []) leaveKind.set(l.person_id, l.kind as 'afastamento' | 'desligamento_temporario')
  for (const t of terms ?? []) terminated.add(t.person_id)
  return { leaveKind, terminated }
}

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ tab?: string; status?: string; ministerio?: string; genero?: string; semEmail?: string }>
}

const TABS = [
  { key: 'todos',       label: 'Todos' },
  { key: 'inscricoes',  label: 'Inscrições' },
  { key: 'obreiros',    label: 'Obreiros' },
  { key: 'alunos',      label: 'Alunos' },
  { key: 'voluntarios', label: 'Voluntários' },
  { key: 'associados',  label: 'Associados' },
  { key: 'visitantes',  label: 'Visitantes' },
]

const OBREIRO_STATUS_COLORS: Record<string, string> = {
  true:  'bg-green-50 text-green-700',
  false: 'bg-gray-100 text-gray-500',
}

const INTEREST_STATUS: Record<string, { label: string; color: string }> = {
  pendente:           { label: 'Pendente',      color: 'bg-yellow-100 text-yellow-700' },
  formulario_enviado: { label: 'Form. enviado',  color: 'bg-blue-100 text-blue-700' },
  em_contato:         { label: 'Em contato',    color: 'bg-purple-100 text-purple-700' },
  em_analise:         { label: 'Em análise',    color: 'bg-blue-100 text-blue-700' },
}

const STUDENT_STAGE_COLORS: Record<string, string> = {
  aguardando: 'bg-amber-50 text-amber-700',
  estudando: 'bg-green-50 text-green-700',
  encerrada: 'bg-slate-100 text-slate-600',
  concluido: 'bg-blue-50 text-blue-700',
  trancado: 'bg-orange-50 text-orange-700',
  reprovado: 'bg-red-50 text-red-700',
  inativo: 'bg-gray-100 text-gray-500',
  sem_turma: 'bg-gray-100 text-gray-600',
}

function daysAgo(dateStr: string): number {
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24))
}

function formatDate(dateStr: string | null): string | null {
  if (!dateStr) return null
  return new Date(dateStr).toLocaleDateString('pt-BR')
}

function getUserDisplayName(user: { email?: string; user_metadata?: Record<string, unknown> } | null | undefined) {
  const metadata = user?.user_metadata ?? {}
  const name = metadata.full_name ?? metadata.name ?? metadata.fullName ?? metadata.display_name
  return typeof name === 'string' && name.trim() ? name : user?.email ?? null
}

function getStudentStage(enrollment: StudentEnrollment | undefined, active: boolean) {
  if (!active) return { label: 'Inativo', color: STUDENT_STAGE_COLORS.inativo }
  if (!enrollment) return { label: 'Sem turma definida', color: STUDENT_STAGE_COLORS.sem_turma }

  if (enrollment.status === 'trancado') return { label: 'Trancado', color: STUDENT_STAGE_COLORS.trancado }
  if (enrollment.status === 'concluido') return { label: 'Concluiu', color: STUDENT_STAGE_COLORS.concluido }
  if (enrollment.status === 'reprovado') return { label: 'Reprovado', color: STUDENT_STAGE_COLORS.reprovado }

  const now = new Date()
  const startsAt = enrollment.school_classes?.starts_at ? new Date(enrollment.school_classes.starts_at) : null
  const endsAt = enrollment.school_classes?.ends_at ? new Date(enrollment.school_classes.ends_at) : null

  if (startsAt && startsAt > now) return { label: 'Aguardando início', color: STUDENT_STAGE_COLORS.aguardando }
  if (endsAt && endsAt < now) return { label: 'Turma encerrada', color: STUDENT_STAGE_COLORS.encerrada }
  return { label: 'Estudando', color: STUDENT_STAGE_COLORS.estudando }
}

function urgencyBadge(dias: number) {
  if (dias <= 1) return { label: dias === 0 ? 'Hoje' : '1d', color: 'bg-green-100 text-green-700' }
  if (dias === 2) return { label: '2d', color: 'bg-yellow-100 text-yellow-700' }
  if (dias === 3) return { label: '3d', color: 'bg-orange-100 text-orange-700' }
  return { label: `${dias}d`, color: 'bg-red-100 text-red-700' }
}

type StudentEnrollment = {
  id: string
  person_id: string
  class_id: string
  status: string
  enrolled_at: string
  school_classes: {
    name: string
    starts_at: string | null
    ends_at: string | null
    schools: { name: string } | null
  } | null
}

export type PessoaRow = {
  id: string
  personId?: string
  classId?: string | null
  nome: string
  detalhe: string | null
  meta?: string | null
  col2: string
  col2Label: string
  badge: { label: string; color: string } | null
  criadoEm: string
  /** usados só pra filtro vindo de link externo (Relatórios) — não exibidos */
  ativo?: boolean
  genero?: string | null
}

export type OpenClassOption = {
  id: string
  school_id: string
  name: string
  starts_at: string | null
  schools: { name: string } | null
}

export default async function PessoasPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { tab = 'todos', status, ministerio, genero, semEmail } = await searchParams
  const supabase = await createClient()

  const { data: org } = await supabase
    .from('organizations')
    .select('id')
    .eq('slug', slug)
    .single()

  const orgId = org?.id ?? ''

  const { data: { user } } = await supabase.auth.getUser()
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

  // Líderes de escola/ministério não veem o diretório geral da base (LGPD) —
  // o vínculo deles fica escopado no Quadro de Obreiros da própria unidade.
  // O redirect é incondicional (mesmo sem vínculo ainda) pra nunca deixar cair
  // na query de baixo, que não tem nenhum filtro por unidade.
  if (userRole === 'lider_eted') {
    const schoolId = preview?.schoolId
      ?? (await supabase.from('school_leaders').select('school_id').eq('organization_id', orgId).eq('user_id', previewViewerId(preview, user?.id)).limit(1).maybeSingle()).data?.school_id
    redirect(schoolId ? `/${slug}/escolas/${schoolId}/equipe` : `/${slug}/escolas`)
  }
  if (userRole === 'lider_ministerio') {
    const ministryId = preview?.ministryId
      ?? (await supabase.from('ministry_leaders').select('ministry_id').eq('organization_id', orgId).eq('user_id', previewViewerId(preview, user?.id)).limit(1).maybeSingle()).data?.ministry_id
    redirect(ministryId ? `/${slug}/ministerios/${ministryId}/equipe` : `/${slug}/ministerios`)
  }

  // Todo o resto que não seja função administrativa geral (obreiro, aluno,
  // associado, cozinha, manutenção...) nunca deveria alcançar esta página,
  // nem por link direto — bloqueio de rota, não só esconder do menu.
  if (!PESSOAS_ROLES.includes(userRole as never)) redirect(`/${slug}/dashboard`)

  // Hospitalidade só cuida de estrutura/hospedagem, e obreiro (sem ser líder)
  // não participa do processo seletivo — a aba de Inscrições (mostra até
  // email de candidato ainda não vinculado a nada) fica fora do alcance dos
  // dois, com bloqueio de rota (não só escondida do menu/abas) igual ao
  // resto da página. Líder de ministério/escola já mexe com inscrições em
  // outro lugar do sistema, então continua vendo aqui também.
  const isHospitalidade = userRole === 'hospitalidade'
  const isPlainObreiro = userRole === 'obreiro_ministerio' || userRole === 'obreiro_eted'
  if ((isHospitalidade || isPlainObreiro) && tab === 'inscricoes') redirect(`/${slug}/pessoas`)

  const isEtedLeader = userRole === 'lider_eted'

  let allowedSchoolIds: string[] | null = null
  if (isEtedLeader) {
    const leaderSchools = preview?.schoolId
      ? [{ school_id: preview.schoolId }]
      : (await supabase
        .from('school_leaders')
        .select('school_id')
        .eq('organization_id', orgId)
        .eq('user_id', user?.id ?? '')).data
    allowedSchoolIds = leaderSchools?.map(row => row.school_id) ?? []
  }

  // Dados para o menu "+ Nova pessoa" (Aluno/Obreiro) — sempre visível no
  // cabeçalho, por isso buscado aqui em vez de dentro da aba específica.
  const sbAdminHeader = createAdminClient()

  let openClassesQuery = sbAdminHeader
    .from('school_classes')
    .select('id, school_id, name, starts_at, schools!inner(name, organization_id, school_type)')
    .eq('active', true)
    .eq('registrations_open', true)
    .eq('schools.organization_id', orgId)
    .in('schools.school_type', [...SCHOOL_APPLICATION_TYPES])
    .order('starts_at', { ascending: true })

  if (allowedSchoolIds) {
    openClassesQuery = openClassesQuery.in('school_id', allowedSchoolIds.length > 0 ? allowedSchoolIds : ['no-match'])
  }

  const [{ data: openClassesRaw }, { data: allSchoolsRaw }, { data: allMinistriesRaw }, preInscricaoScope] = await Promise.all([
    openClassesQuery,
    supabase.from('schools').select('id, name').eq('organization_id', orgId).eq('active', true).order('name'),
    supabase.from('ministries').select('id, name').eq('organization_id', orgId).eq('active', true).order('name'),
    isHospitalidade ? Promise.resolve(null) : getPreInscricaoScope(orgId),
  ])

  const headerOpenClasses = (openClassesRaw ?? []) as unknown as Array<{
    id: string
    school_id: string
    name: string
    starts_at: string | null
    schools: { name: string } | null
  }>
  const allSchools = (allSchoolsRaw ?? []) as Array<{ id: string; name: string }>
  const allMinistries = (allMinistriesRaw ?? []) as Array<{ id: string; name: string }>

  // "Obreiro direto" (cria pessoa + login de uma vez, diferente de aluno/
  // obreiro por pré-inscrição) é uma das opções do botão "+ Adicionar",
  // disponível em qualquer aba pra quem pode operar.
  const canCreateObreiro = isOperationalManager(userRole)
  const staffRoles = canCreateObreiro ? await loadStaffRoles(supabase) : []

  // "+ Nova pessoa" só cria candidatos (pré-inscrição de aluno/obreiro), que
  // caem direto na aba Inscrições — sem sentido pra quem não vê essa aba.
  const visibleTabs = TABS.filter(t => !((isHospitalidade || isPlainObreiro) && t.key === 'inscricoes'))

  return (
    <>
      <Header
        title="Pessoas"
        actions={
          isHospitalidade ? undefined : (
            <div className="flex items-center gap-2">
              {MANAGEMENT_ROLES.includes(userRole as never) && (
                <Link
                  href={`/${slug}/pessoas/importar`}
                  title="Importar pessoas"
                  className="flex items-center gap-1.5 px-3 py-2 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 transition-colors"
                >
                  <Upload className="size-4" />
                  <span className="hidden sm:inline">Importar</span>
                </Link>
              )}
              <NovaPessoaButton
                slug={slug}
                orgId={orgId}
                openClasses={headerOpenClasses.map(c => ({
                  id: c.id,
                  school_id: c.school_id,
                  name: c.name,
                  starts_at: c.starts_at,
                  schoolName: c.schools?.name ?? null,
                }))}
                ministries={allMinistries}
                schools={allSchools}
                preInscricaoSchools={preInscricaoScope?.schools ?? []}
                staffRoles={staffRoles}
                canCreateObreiroDireto={canCreateObreiro}
                criarPreInscricaoManual={criarPreInscricaoManual.bind(null, orgId, slug)}
                criarPreInscricaoObreiroManual={criarPreInscricaoObreiroManual.bind(null, orgId, slug)}
              />
            </div>
          )
        }
      />
      <main className="p-4 md:p-6 space-y-4">

        <div className="flex items-center justify-between gap-3 -mt-2">
          <p className="text-xs text-gray-400">
            Diretório geral da base. Vínculos com escola ou ministério (papel, entrada/saída) ficam no Quadro de Obreiros de cada unidade.
          </p>
          {MANAGEMENT_ROLES.includes(userRole as never) && (
            <Link
              href={`/${slug}/pessoas/relatorios`}
              className="flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700 shrink-0"
            >
              <BarChart3 className="size-3.5" />
              Relatórios
            </Link>
          )}
        </div>

        {/* Tabs — ficam fora do Suspense: não recarregam nem piscam ao trocar de aba */}
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl overflow-x-auto scrollbar-none">
          {visibleTabs.map(t => (
            <Link
              key={t.key}
              href={`/${slug}/pessoas?tab=${t.key}`}
              className={`px-3 sm:px-4 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                tab === t.key
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {t.label}
            </Link>
          ))}
        </div>

        {/* Conteúdo da aba: componente próprio, streamado — só essa área mostra
            skeleton ao trocar de aba/buscar, em vez da página inteira. */}
        <Suspense key={tab} fallback={<SkTable rows={8} cols={4} />}>
          <PessoasTabContent
            slug={slug}
            orgId={orgId}
            tab={tab}
            allowedSchoolIds={allowedSchoolIds}
            supabase={supabase}
            initialStatus={status}
            initialMinisterio={ministerio}
            initialGenero={genero}
            initialSemEmail={semEmail === 'true'}
          />
        </Suspense>
      </main>
    </>
  )
}

// ── Conteúdo específico de cada aba ─────────────────────────────────────────
// Componente assíncrono separado (e streamado via <Suspense> acima) para que
// trocar de aba não recarregue cabeçalho/abas — só essa parte refaz queries.

async function PessoasTabContent({
  slug, orgId, tab, allowedSchoolIds, supabase, initialStatus, initialMinisterio, initialGenero, initialSemEmail,
}: {
  slug: string
  orgId: string
  tab: string
  allowedSchoolIds: string[] | null
  supabase: Awaited<ReturnType<typeof createClient>>
  initialStatus?: string
  initialMinisterio?: string
  initialGenero?: string
  initialSemEmail?: boolean
}) {
  const sbAdmin = createAdminClient()

  // openClasses só é usado pelo seletor de turma da aba Alunos — buscar isso
  // em toda navegação (mesmo em "Todos"/"Obreiros"/etc.) era desperdício.
  let openClasses: OpenClassOption[] = []

  if (tab === 'alunos') {
    let openClassesQuery = sbAdmin
      .from('school_classes')
      .select('id, school_id, name, starts_at, schools!inner(name, organization_id, school_type)')
      .eq('active', true)
      .eq('registrations_open', true)
      .eq('schools.organization_id', orgId)
      .in('schools.school_type', [...SCHOOL_APPLICATION_TYPES])
      .order('starts_at', { ascending: true })

    if (allowedSchoolIds) {
      openClassesQuery = openClassesQuery.in('school_id', allowedSchoolIds.length > 0 ? allowedSchoolIds : ['no-match'])
    }

    const { data: openClassesRaw } = await openClassesQuery
    openClasses = (openClassesRaw ?? []) as unknown as typeof openClasses
  }

  async function trocarTurmaAluno(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const { createClient } = await import('@/lib/supabase/server')
    const { redirect } = await import('next/navigation')
    const db = adm()
    const authClient = await createClient()
    const personId = formData.get('person_id') as string
    const classId = formData.get('class_id') as string
    const orgIdForm = formData.get('org_id') as string

    if (!personId || !classId || !orgIdForm) return

    const { data: { user } } = await authClient.auth.getUser()
    const { data: orgUsers } = await authClient
      .from('organization_users')
      .select('organization_id, roles(name)')
      .eq('user_id', user?.id ?? '')
      .eq('active', true)

    const userOrgRows = (orgUsers ?? []) as unknown as Array<{
      organization_id: string | null
      roles: { name: string } | null
    }>
    const superadminRow = userOrgRows.find(row => row.roles?.name === 'superadmin')
    const currentOrgRow = userOrgRows.find(row => row.organization_id === orgIdForm)
    const role = superadminRow?.roles?.name ?? currentOrgRow?.roles?.name ?? ''

    const { data: classRow } = await db
      .from('school_classes')
      .select('id, school_id, schools!inner(organization_id, school_type)')
      .eq('id', classId)
      .eq('active', true)
      .eq('registrations_open', true)
      .eq('schools.organization_id', orgIdForm)
      .in('schools.school_type', [...SCHOOL_APPLICATION_TYPES])
      .single()

    if (!classRow) return

    if (role === 'lider_eted') {
      const { data: leaderLink } = await db
        .from('school_leaders')
        .select('id')
        .eq('organization_id', orgIdForm)
        .eq('user_id', user?.id ?? '')
        .eq('school_id', classRow.school_id)
        .maybeSingle()
      if (!leaderLink) return
    }

    const { data: currentEnrollments } = await db
      .from('class_students')
      .select('id, school_classes!inner(schools!inner(organization_id))')
      .eq('person_id', personId)
      .eq('school_classes.schools.organization_id', orgIdForm)
      .eq('status', 'ativo')

    const enrollmentIds = (currentEnrollments ?? []).map(row => row.id)
    if (enrollmentIds.length > 0) {
      await db.from('class_students').delete().in('id', enrollmentIds)
    }

    await db.from('class_students').upsert({
      class_id: classId,
      person_id: personId,
      status: 'ativo',
    }, { onConflict: 'class_id,person_id' })

    redirect(`/${slug}/pessoas?tab=alunos`)
  }

  // ── Dados por aba ──────────────────────────────────────────────────────

  type InscritoItem = {
    id: string
    tipo: string
    tipoColor: string
    nome: string
    email: string | null
    escola: string | null
    status: string
    criadoEm: string
    diasAberto: number
  }

  const inscritoItems: InscritoItem[] = []

  if (tab === 'inscricoes') {
    // Pré-inscrições públicas
    type IFRaw = { id: string; full_name: string; email: string; status: string; created_at: string; schools: { name: string } | null }
    // As três listas saem juntas (antes, uma esperava a outra).
    const [{ data: iforms }, { data: sapps }, { data: staffapps }] = await Promise.all([
      sbAdmin
        .from('school_interest_forms')
        .select('id, full_name, email, status, created_at, schools(name)')
        .eq('organization_id', orgId)
        .not('status', 'in', '("convertido","descartado")')
        .order('created_at', { ascending: false }),
      sbAdmin
        .from('student_applications')
        .select('id, status, applied_at, people(full_name), schools(name)')
        .eq('organization_id', orgId)
        .not('status', 'in', '("aprovado","reprovado","cancelado")')
        .order('applied_at', { ascending: false }),
      sbAdmin
        .from('staff_applications')
        .select('id, status, applied_at, people(full_name)')
        .eq('organization_id', orgId)
        .not('status', 'in', '("aprovado","reprovado","cancelado")')
        .order('applied_at', { ascending: false }),
    ])
    for (const r of ((iforms ?? []) as unknown as IFRaw[])) {
      inscritoItems.push({
        id: r.id, tipo: 'Pré-inscrição', tipoColor: 'bg-indigo-50 text-indigo-700',
        nome: r.full_name, email: r.email,
        escola: (r.schools as { name: string } | null)?.name ?? null,
        status: r.status, criadoEm: r.created_at, diasAberto: daysAgo(r.created_at),
      })
    }

    // Candidatos a Aluno
    type SAraw = { id: string; status: string; applied_at: string; people: { full_name: string } | null; schools: { name: string } | null }
    for (const r of ((sapps ?? []) as unknown as SAraw[])) {
      inscritoItems.push({
        id: r.id, tipo: 'Candidato a Aluno', tipoColor: 'bg-sky-50 text-sky-700',
        nome: r.people?.full_name ?? '—', email: null,
        escola: (r.schools as { name: string } | null)?.name ?? null,
        status: r.status, criadoEm: r.applied_at, diasAberto: daysAgo(r.applied_at),
      })
    }

    // Candidatos a Obreiro
    type StaffRaw = { id: string; status: string; applied_at: string; people: { full_name: string } | null }
    for (const r of ((staffapps ?? []) as unknown as StaffRaw[])) {
      inscritoItems.push({
        id: r.id, tipo: 'Candidato a Obreiro', tipoColor: 'bg-amber-50 text-amber-700',
        nome: r.people?.full_name ?? '—', email: null, escola: null,
        status: r.status, criadoEm: r.applied_at, diasAberto: daysAgo(r.applied_at),
      })
    }

    inscritoItems.sort((a, b) => b.diasAberto - a.diasAberto)
  }

  let rows: PessoaRow[] = []

  if (tab === 'todos') {
    // Exclui pré-inscritos ainda não convertidos (ficam na aba Inscritos)
    const query = supabase
      .from('people')
      .select('id, full_name, preferred_name, gender, source, created_at')
      .eq('organization_id', orgId)
      .order('full_name')

    const { data, error } = await query

    if (!error) {
      rows = ((data ?? []) as unknown as { id: string; full_name: string; preferred_name: string | null; gender: string | null; source: string | null; created_at: string }[])
        .filter(p => p.source !== 'pre_inscricao_publica')
        .map(p => ({
          id: p.id,
          nome: p.full_name,
          detalhe: p.preferred_name ?? null,
          col2: '',
          col2Label: '',
          badge: null,
          criadoEm: p.created_at,
          genero: p.gender,
        }))
    } else {
      // Fallback se a coluna source ainda não existir (migration pendente)
      const { data: fallbackData } = await supabase
        .from('people')
        .select('id, full_name, preferred_name, gender, created_at')
        .eq('organization_id', orgId)
        .order('full_name')

      rows = (fallbackData ?? []).map(p => ({
        id: p.id,
        nome: p.full_name,
        detalhe: p.preferred_name ?? null,
        col2: '',
        col2Label: '',
        badge: null,
        criadoEm: p.created_at,
        genero: p.gender,
      }))
    }

    const personIds = rows.map(r => r.id)
    if (personIds.length > 0) {
      const [{ data: staffRows }, { data: studentRows }, { data: statusRows }, link] = await Promise.all([
        supabase.from('staff_profiles').select('person_id, active').eq('organization_id', orgId).in('person_id', personIds),
        supabase.from('student_profiles').select('person_id, active').eq('organization_id', orgId).in('person_id', personIds),
        supabase.from('person_status_history').select('person_id, status').in('person_id', personIds).is('ended_at', null),
        loadLinkSituations(orgId, personIds),
      ])

      const staffActiveByPerson = new Map<string, boolean>()
      for (const s of (staffRows ?? []) as { person_id: string; active: boolean }[]) {
        if (s.active || !staffActiveByPerson.has(s.person_id)) staffActiveByPerson.set(s.person_id, s.active)
      }
      const studentActiveByPerson = new Map<string, boolean>()
      for (const s of (studentRows ?? []) as { person_id: string; active: boolean }[]) {
        if (s.active || !studentActiveByPerson.has(s.person_id)) studentActiveByPerson.set(s.person_id, s.active)
      }
      const currentStatusByPerson = new Map<string, string>()
      for (const s of (statusRows ?? []) as { person_id: string; status: string }[]) {
        currentStatusByPerson.set(s.person_id, s.status)
      }

      const OTHER_STATUS_BADGE: Record<string, { label: string; color: string }> = {
        voluntario: { label: 'Voluntário', color: 'bg-indigo-50 text-indigo-700' },
        associado: { label: 'Associado', color: 'bg-indigo-50 text-indigo-700' },
        visitante: { label: 'Visitante', color: 'bg-purple-50 text-purple-700' },
      }

      rows = rows.map(r => {
        const staffActive = staffActiveByPerson.get(r.id)
        const studentActive = studentActiveByPerson.get(r.id)
        let badge: PessoaRow['badge'] = null
        const leaveKind = link.leaveKind.get(r.id)
        if (leaveKind) badge = LINK_BADGES[leaveKind]
        else if (staffActive === true) badge = { label: 'Obreiro', color: 'bg-green-50 text-green-700' }
        else if (studentActive === true) badge = { label: 'Aluno', color: 'bg-blue-50 text-blue-700' }
        else if (currentStatusByPerson.has(r.id)) badge = OTHER_STATUS_BADGE[currentStatusByPerson.get(r.id)!] ?? null
        else if (staffActive === false && link.terminated.has(r.id)) badge = LINK_BADGES.desligado
        else if (staffActive === false || studentActive === false) badge = { label: 'Inativo', color: 'bg-gray-100 text-gray-500' }
        return { ...r, badge }
      })
    }
  }

  if (tab === 'obreiros') {
    type ObreiroRaw = { id: string; role_title: string | null; area: string | null; active: boolean; user_id?: string | null; created_at: string; people: { id: string; full_name: string } | null }
    const result = await supabase
      .from('staff_profiles')
      .select('id, role_title, area, active, user_id, created_at, people(id, full_name)')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false })

    let staffProfiles = (result.data ?? []) as unknown as ObreiroRaw[]
    if (result.error) {
      const fallback = await supabase
        .from('staff_profiles')
        .select('id, role_title, area, created_at, people(id, full_name)')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false })
      staffProfiles = (fallback.data ?? []) as unknown as ObreiroRaw[]
    }

    const obreiroPersonIds = staffProfiles.map(s => s.people?.id).filter((id): id is string => Boolean(id))
    const obreiroUserIds = staffProfiles.map(s => s.user_id).filter((id): id is string => Boolean(id))
    // Ministérios, papéis e situação de vínculo só dependem da lista acima:
    // as três consultas saem juntas.
    const [{ data: ministryLinks }, { data: orgUsersRaw }, link] = await Promise.all([
      obreiroPersonIds.length > 0
        ? supabase.from('ministry_members').select('person_id, ministries(name)').in('person_id', obreiroPersonIds).eq('active', true)
        : Promise.resolve({ data: [] }),
      obreiroUserIds.length > 0
        ? supabase.from('organization_users').select('user_id, roles(label)').eq('organization_id', orgId).in('user_id', obreiroUserIds)
        : Promise.resolve({ data: [] }),
      loadLinkSituations(orgId, obreiroPersonIds),
    ])
    const ministryNameByPersonId = new Map<string, string>()
    if (obreiroPersonIds.length > 0) {
      type MinistryMemberRaw = { person_id: string; ministries: { name: string } | null }
      for (const link of ((ministryLinks ?? []) as unknown) as MinistryMemberRaw[]) {
        if (!link.ministries) continue
        const existing = ministryNameByPersonId.get(link.person_id)
        ministryNameByPersonId.set(link.person_id, existing ? `${existing}, ${link.ministries.name}` : link.ministries.name)
      }
    }

    // "Função" mostra o PAPEL de verdade (ex. "Obreiro de Ministério", de
    // organization_users.roles) — antes mostrava staff_profiles.role_title
    // (texto livre, tipo "Responsável por organizar os momentos de
    // intercessão..."), que é uma descrição complementar, não o cargo.
    const roleLabelByUserId = new Map<string, string>()
    if (obreiroUserIds.length > 0) {
      type OrgUserRoleRaw = { user_id: string; roles: { label: string } | null }
      for (const row of ((orgUsersRaw ?? []) as unknown) as OrgUserRoleRaw[]) {
        if (row.roles?.label) roleLabelByUserId.set(row.user_id, row.roles.label)
      }
    }

    const obreiroBadge = (s: ObreiroRaw): PessoaRow['badge'] => {
      const personId = s.people?.id
      const leaveKind = personId ? link.leaveKind.get(personId) : undefined
      if (leaveKind) return LINK_BADGES[leaveKind]
      if (!s.active && personId && link.terminated.has(personId)) return LINK_BADGES.desligado
      return { label: s.active ? 'Ativo' : 'Inativo', color: OBREIRO_STATUS_COLORS[String(s.active)] }
    }
    rows = staffProfiles.map(s => ({
      id: s.id,
      personId: s.people?.id,
      nome: s.people?.full_name ?? '—',
      detalhe: s.area ?? (s.people?.id ? ministryNameByPersonId.get(s.people.id) ?? null : null),
      meta: s.user_id ? null : 'Obreiro sem cadastro',
      col2: (s.user_id ? roleLabelByUserId.get(s.user_id) : null) ?? s.role_title ?? '—',
      col2Label: 'Função',
      badge: obreiroBadge(s),
      criadoEm: s.created_at,
      ativo: s.active,
    }))
  }

  if (tab === 'alunos') {
    type AlunoRaw = { id: string; active: boolean; accepted_by?: string | null; created_at: string; people: { id: string; full_name: string } | null }
    const result = await supabase
      .from('student_profiles')
      .select('id, active, accepted_by, created_at, people(id, full_name)')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false })

    let studentProfiles = (result.data ?? []) as unknown as AlunoRaw[]

    if (result.error) {
      const fallback = await supabase
        .from('student_profiles')
        .select('id, active, created_at, people(id, full_name)')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false })
      studentProfiles = (fallback.data ?? []) as unknown as AlunoRaw[]
    }

    const personIds = studentProfiles
      .map(student => student.people?.id)
      .filter((id): id is string => Boolean(id))

    const acceptedByByPerson = new Map<string, string>()

    for (const student of studentProfiles) {
      const personId = student.people?.id
      if (personId && student.accepted_by) acceptedByByPerson.set(personId, student.accepted_by)
    }

    // Quem aceitou (2 fontes) e a matrícula de cada aluno só dependem da lista
    // de alunos: as três consultas saem juntas.
    const [{ data: acceptedApps }, convertedFormsResult, { data: enrollments }] = personIds.length > 0
      ? await Promise.all([
        sbAdmin
          .from('student_applications')
          .select('person_id, reviewed_by, reviewed_at')
          .eq('organization_id', orgId)
          .eq('status', 'aprovado')
          .in('person_id', personIds)
          .not('reviewed_by', 'is', null)
          .order('reviewed_at', { ascending: false }),
        sbAdmin
          .from('school_interest_forms')
          .select('person_id, reviewed_by, reviewed_at, responded_at')
          .eq('organization_id', orgId)
          .eq('status', 'convertido')
          .in('person_id', personIds)
          .not('reviewed_by', 'is', null)
          .order('reviewed_at', { ascending: false }),
        supabase
          .from('class_students')
          .select('id, person_id, class_id, status, enrolled_at, school_classes(name, starts_at, ends_at, schools(name))')
          .in('person_id', personIds)
          .order('enrolled_at', { ascending: false }),
      ])
      : [{ data: [] }, { data: [], error: null }, { data: [] }]

    if (personIds.length > 0) {

      for (const app of (acceptedApps ?? []) as Array<{ person_id: string; reviewed_by: string | null }>) {
        if (app.reviewed_by && !acceptedByByPerson.has(app.person_id)) {
          acceptedByByPerson.set(app.person_id, app.reviewed_by)
        }
      }

      if (!convertedFormsResult.error) {
        for (const form of (convertedFormsResult.data ?? []) as Array<{ person_id: string | null; reviewed_by: string | null }>) {
          if (form.person_id && form.reviewed_by && !acceptedByByPerson.has(form.person_id)) {
            acceptedByByPerson.set(form.person_id, form.reviewed_by)
          }
        }
      }
    }

    const accepterIds = [...new Set([...acceptedByByPerson.values()])]
    const accepterNames = new Map<string, string>()

    if (accepterIds.length > 0) {
      // Busca só quem aceitou (costumam ser poucas pessoas), todos juntos —
      // antes baixava até 1000 usuários do Auth pra achar esses poucos nomes.
      await Promise.all(accepterIds
        .map(async (id) => {
          const { data } = await sbAdmin.auth.admin.getUserById(id)
          const displayName = getUserDisplayName(data.user)
          if (displayName) accepterNames.set(id, displayName)
        }))
    }

    let enrollmentsByPerson = new Map<string, StudentEnrollment>()

    if (personIds.length > 0) {
      enrollmentsByPerson = ((enrollments ?? []) as unknown as StudentEnrollment[])
        .reduce((map, enrollment) => {
          const current = map.get(enrollment.person_id)
          const currentStart = current?.school_classes?.starts_at ?? ''
          const nextStart = enrollment.school_classes?.starts_at ?? ''
          if (!current || nextStart > currentStart) map.set(enrollment.person_id, enrollment)
          return map
        }, new Map<string, StudentEnrollment>())
    }

    rows = studentProfiles.map(s => {
      const personId = s.people?.id ?? ''
      const enrollment = enrollmentsByPerson.get(personId)
      const stage = getStudentStage(enrollment, s.active)
      const className = enrollment?.school_classes?.name ?? 'Sem turma definida'
      const schoolName = enrollment?.school_classes?.schools?.name
      const startsAt = formatDate(enrollment?.school_classes?.starts_at ?? null)
      const endsAt = formatDate(enrollment?.school_classes?.ends_at ?? null)
      const period = startsAt && endsAt ? `${startsAt} até ${endsAt}` : startsAt ? `Início: ${startsAt}` : null
      const acceptedBy = acceptedByByPerson.get(personId)

      return {
        id: s.id,
        personId,
        classId: enrollment?.class_id ?? null,
        nome: s.people?.full_name ?? '—',
        detalhe: [schoolName, period].filter(Boolean).join(' · ') || null,
        meta: acceptedBy ? `Aceito por ${accepterNames.get(acceptedBy) ?? 'usuário não encontrado'}` : 'Aceito por: não registrado',
        col2: className,
        col2Label: 'Turma',
        badge: stage,
        criadoEm: s.created_at,
        ativo: s.active,
      }
    })
  }

  if (tab === 'voluntarios' || tab === 'associados') {
    type StatusRaw = { id: string; person_id: string; status: string; started_at: string; people: { id: string; full_name: string } | null }
    const { data } = await supabase
      .from('person_status_history')
      .select('id, person_id, status, started_at, people(id, full_name)')
      .eq('status', tab === 'voluntarios' ? 'voluntario' : 'associado')
      .is('ended_at', null)
      .order('started_at', { ascending: false })
    rows = ((data ?? []) as unknown as StatusRaw[])
      .filter(r => r.people != null)
      .map(r => ({
        id: r.id,
        personId: r.people?.id,
        nome: r.people?.full_name ?? '—',
        detalhe: null,
        col2: new Date(r.started_at).toLocaleDateString('pt-BR'),
        col2Label: 'Desde',
        badge: { label: tab === 'voluntarios' ? 'Voluntário' : 'Associado', color: 'bg-indigo-50 text-indigo-700' },
        criadoEm: r.started_at,
      }))
  }

  if (tab === 'visitantes') {
    type StatusRaw = { id: string; person_id: string; status: string; started_at: string; ended_at: string | null; people: { id: string; full_name: string } | null }
    const { data } = await supabase
      .from('person_status_history')
      .select('id, person_id, status, started_at, ended_at, people(id, full_name)')
      .eq('status', 'visitante')
      .order('started_at', { ascending: false })
      .limit(100)
    rows = ((data ?? []) as unknown as StatusRaw[])
      .filter(r => r.people != null)
      .map(r => ({
        id: r.id,
        personId: r.people?.id,
        nome: r.people?.full_name ?? '—',
        detalhe: null,
        col2: new Date(r.started_at).toLocaleDateString('pt-BR'),
        col2Label: 'Visita em',
        badge: r.ended_at
          ? { label: 'Encerrada', color: 'bg-gray-100 text-gray-500' }
          : { label: 'Ativo', color: 'bg-green-50 text-green-700' },
        criadoEm: r.started_at,
      }))
  }

  // "Todos" já vem ordenado por nome do banco; as outras abas vêm por
  // criadoEm (mais recente primeiro) — isso vira o valor padrão do seletor
  // de ordenação no cliente (a reordenação em si é local, sem ida ao
  // servidor, já que os dados já estão todos carregados).
  const defaultSort = tab === 'todos' ? 'nome_asc' : 'recente'

  const col2Label = rows[0]?.col2Label ?? 'Detalhe'
  const badgeLabel = tab === 'alunos' ? 'Etapa' : 'Status'

  return (
    <>
      {/* ── Aba Inscrições ────────────────────────────────────────────────── */}
      {tab === 'inscricoes' && (
        <>
          {!inscritoItems.length ? (
            <div className="bg-white rounded-xl border border-dashed border-gray-300 p-10 text-center">
              <p className="text-gray-400 text-sm">Nenhuma inscrição pendente.</p>
              <Link href={`/${slug}/inscricoes`} className="text-xs text-brand-500 hover:underline mt-2 inline-block">
                Ver todas as inscrições →
              </Link>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-gray-100 flex items-center justify-between">
                <p className="text-xs text-gray-400">{inscritoItems.length} inscrição{inscritoItems.length !== 1 ? 'ões' : ''} ativa{inscritoItems.length !== 1 ? 's' : ''}</p>
                <Link href={`/${slug}/inscricoes`} className="text-xs text-brand-500 hover:text-brand-700 font-medium">
                  Gerenciar todas →
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-sm">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="text-left px-4 py-3 font-medium text-gray-600 w-14">Dias</th>
                      <th className="text-left px-4 py-3 font-medium text-gray-600">Nome</th>
                      <th className="hidden sm:table-cell text-left px-4 py-3 font-medium text-gray-600">Tipo</th>
                      <th className="hidden md:table-cell text-left px-4 py-3 font-medium text-gray-600">Escola</th>
                      <th className="text-left px-4 py-3 font-medium text-gray-600">Status</th>
                      <th className="text-right px-4 py-3 font-medium text-gray-600"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {inscritoItems.map(item => {
                      const urgency = urgencyBadge(item.diasAberto)
                      const statusInfo = INTEREST_STATUS[item.status] ?? { label: item.status, color: 'bg-gray-100 text-gray-500' }
                      const tabDestino = item.tipo === 'Pré-inscrição' ? 'pre_inscricao' : item.tipo === 'Candidato a Aluno' ? 'aluno' : 'obreiro'
                      return (
                        <ClickableRow key={`${item.tipo}-${item.id}`} href={`/${slug}/inscricoes?tab=${tabDestino}`}>
                          <td className="px-4 py-3">
                            <span className={`inline-flex items-center justify-center min-w-[2.5rem] px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${urgency.color}`}>
                              {urgency.label}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-gray-900">{item.nome}</p>
                            {item.email && <p className="text-xs text-gray-400">{item.email}</p>}
                          </td>
                          <td className="hidden sm:table-cell px-4 py-3">
                            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${item.tipoColor}`}>
                              {item.tipo}
                            </span>
                          </td>
                          <td className="hidden md:table-cell px-4 py-3 text-xs text-gray-500">
                            {item.escola ?? '—'}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${statusInfo.color}`}>
                              {statusInfo.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <ChevronRight className="size-4 text-gray-300 inline-block" aria-hidden />
                          </td>
                        </ClickableRow>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ── Abas padrão ───────────────────────────────────────────────────── */}
      {tab !== 'inscricoes' && (
        <PessoasList
          rows={rows}
          tab={tab}
          slug={slug}
          initialStatus={initialStatus}
          initialMinisterio={initialMinisterio}
          initialGenero={initialGenero}
          initialSemEmail={initialSemEmail}
          orgId={orgId}
          openClasses={openClasses}
          trocarTurmaAluno={trocarTurmaAluno}
          col2Label={col2Label}
          badgeLabel={badgeLabel}
          defaultSort={defaultSort}
        />
      )}
    </>
  )
}
