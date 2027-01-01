import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { renewDraftFormTokens } from '@/lib/draftFormToken'
import { financeiroTabs, type AreaTab } from '@/lib/areaTabs'
import { AppShell } from '@/components/layout/AppShell'
import { SuperAdminContextBar } from '@/components/layout/SuperAdminContextBar'
import { notFound, redirect } from 'next/navigation'
import { accentCssVars } from '@/lib/accent-colors'
import { getRolePreview, previewViewerId, isSimulatingRole } from '@/lib/role-preview'
import { getMySchools, getMyMinistries } from '@/lib/auth/unit-access'
import { asLooseClient } from '@/lib/supabase/loose-client'
import { FeedbackButton } from '@/components/layout/FeedbackButton'
import { canManagePayments } from '@/lib/auth/payment-access'
import { isManagementRole, isGeneralFinanceRole, MANUTENCAO_ROLES, HOSPEDAGEM_ROLES, KITCHEN_ROLES, PESSOAS_ROLES, userHasAnyRole } from '@/lib/auth/permissions'
import { Toaster } from 'sonner'
import { Suspense } from 'react'
import { FlashToast } from '@/components/ui/FlashToast'
import { BackTracker } from '@/components/layout/BackTracker'
import { ScreenViewTracker } from '@/components/research/ScreenViewTracker'
import { PushNotificationManager } from '@/components/PushNotificationManager'
import { ChatDeliveryListener } from './chat/ChatDeliveryListener'
import { CadastroIncompletoAlert } from '@/components/layout/CadastroIncompletoAlert'
import { getAccountPersonIds } from '@/lib/org-documents/subject'
import { getPersonAudiences, getPreviewAudiences, getSubjectDocuments, type SubjectDocument } from '@/lib/org-documents/pending'
import type { BottomBarItem } from '@/components/layout/BottomNav'

type RegularNavItem = { href: string; label: string; icon: string; alert?: boolean }
type DividerNavItem  = { divider: true; label: string }
type NavItem = RegularNavItem | DividerNavItem

const PESSOAL_DIVIDER: DividerNavItem = { divider: true, label: 'Pessoal' }
const PESSOAL_ICONS   = new Set(['refeicoes', 'contas', 'carteirinha', 'minha-lavanderia', 'documentos'])

function addPersonalSplit(items: RegularNavItem[], personalIcons = PESSOAL_ICONS): NavItem[] {
  const op   = items.filter(i => !personalIcons.has(i.icon))
  const pers = items.filter(i =>  personalIcons.has(i.icon))
  if (pers.length === 0) return op
  return [...op, PESSOAL_DIVIDER, ...pers]
}

// ── Modo Pessoal x Administração ────────────────────────────────────────────
// Itens "universais" aparecem nos dois modos; o resto do navItems final (que já
// passou por addPersonalSplit) é dividido pela posição do divisor "Pessoal".
const UNIVERSAL_ICONS = new Set(['dashboard', 'calendario', 'pendentes', 'solicitacoes', 'chat'])

function splitNavByMode(navItems: NavItem[]) {
  const dividerIdx = navItems.findIndex(i => 'divider' in i)
  const before = (dividerIdx === -1 ? navItems : navItems.slice(0, dividerIdx)) as RegularNavItem[]
  const personal = (dividerIdx === -1 ? [] : navItems.slice(dividerIdx + 1)) as RegularNavItem[]
  const universal = before.filter(i => UNIVERSAL_ICONS.has(i.icon))
  const admin = before.filter(i => !UNIVERSAL_ICONS.has(i.icon))
  return { universal, admin, personal }
}

const NAV_SECTION_BY_ICON: Record<string, string> = {
  pessoas: 'Pessoas & Times', presenca: 'Pessoas & Times', obreiros: 'Pessoas & Times',
  escolas: 'Pessoas & Times', inscricoes: 'Pessoas & Times', checkin: 'Pessoas & Times', ministerios: 'Pessoas & Times',
  comunicacao: 'Pessoas & Times',
  reservas: 'Hospedagem', hospedagem: 'Hospedagem', professores: 'Hospedagem', quartos: 'Hospedagem', lavanderia: 'Hospedagem',
  cozinha: 'Cozinha', estoque: 'Cozinha', receitas: 'Cozinha',
  'estoque-manutencao': 'Manutenção',
  financeiro: 'Financeiro', caixa: 'Financeiro',
  configuracoes: 'Configurações',
}

function sectionize(items: RegularNavItem[]): NavItem[] {
  // Agrupa de verdade por seção (não só "mudou desde o item anterior") —
  // `withAccumulatedExtras` pode colocar um item de uma seção já vista lá
  // no fim da lista (ex. "Pessoas" reaparecendo depois de "Hospedagem"),
  // o que duplicava o cabeçalho da seção se a checagem fosse só posicional.
  const bucketOrder: (string | null)[] = []
  const buckets = new Map<string | null, RegularNavItem[]>()
  for (const item of items) {
    const section = NAV_SECTION_BY_ICON[item.icon] ?? null
    if (!buckets.has(section)) {
      buckets.set(section, [])
      bucketOrder.push(section)
    }
    buckets.get(section)!.push(item)
  }
  const out: NavItem[] = []
  for (const section of bucketOrder) {
    if (section) out.push({ divider: true, label: section })
    out.push(...buckets.get(section)!)
  }
  return out
}

// Tela "Ver tudo": mostra TUDO que o papel tem acesso, independente do modo atual.
function buildAllAppsItems(universal: RegularNavItem[], admin: RegularNavItem[], personal: RegularNavItem[]): NavItem[] {
  const out: NavItem[] = []
  if (universal.length) out.push({ divider: true, label: 'Visão geral' }, ...universal)
  out.push(...sectionize(admin))
  if (personal.length) out.push({ divider: true, label: 'Pessoal' }, ...personal)
  return out
}

// Remove divisores de seção que ficaram sem nenhum item depois de um filtro.
function dropEmptySections(items: NavItem[]): NavItem[] {
  const out: NavItem[] = []
  let pendingDivider: NavItem | null = null
  for (const item of items) {
    if ('divider' in item) { pendingDivider = item; continue }
    if (pendingDivider) { out.push(pendingDivider); pendingDivider = null }
    out.push(item)
  }
  return out
}

// Telas que viraram abas de uma área (lib/areaTabs) saem do menu, mas não
// somem (princípio 5): continuam na busca "Pesquisar menus…", para quem tem a
// área no menu.
function buildAreaSearchItems(slug: string, navItems: NavItem[], allRoles: string[], hasPaymentAccess: boolean): RegularNavItem[] {
  const hrefs = new Set(navItems.filter((i): i is RegularNavItem => !('divider' in i)).map(i => i.href))
  const out: RegularNavItem[] = []
  const add = (tabs: AreaTab[], icon: string, skipFirst = true) => {
    for (const t of skipFirst ? tabs.slice(1) : tabs) out.push({ href: t.href, label: t.searchLabel ?? t.label, icon })
  }
  if (hrefs.has(`/${slug}/cozinha`)) {
    out.push({ href: `/${slug}/cozinha/estoque`, label: 'Estoque da cozinha', icon: 'estoque' })
    out.push({ href: `/${slug}/cozinha/receitas`, label: 'Receitas', icon: 'receitas' })
  }
  if (hrefs.has(`/${slug}/manutencao`) && userHasAnyRole(allRoles, MANUTENCAO_ROLES)) {
    out.push({ href: `/${slug}/manutencao/estoque`, label: 'Estoque da manutenção', icon: 'estoque-manutencao' })
  }
  if (hrefs.has(`/${slug}/financeiro`)) add(financeiroTabs(slug, hasPaymentAccess), 'financeiro')
  return out
}

function buildNav(slug: string, role: string, accumulatedRoles: string[], hasPending: boolean, hasReservationsPending: boolean, hasOwnCashScope: boolean, laundryEnabled: boolean, hasChatUnread: boolean, idCardEnabled: boolean, hasSchoolLinks = false, hasMinistryLinks = false, hasInscricoesScope = false, ministryCount = 0, hasMinistryMessages = false, hasSchoolMessages = false, hasProcessesAwaitingDh = false, hasCheckinAccess = false, schoolCount = 0, hasOrgDocuments = false, hasUnsignedDocuments = false, hasPaymentAccess = false): NavItem[] {
  const allRoles = [role, ...accumulatedRoles]
  const is = (r: string) => allRoles.includes(r)
  const isManagement        = isManagementRole(role)
  const isLiderMinisterio   = is('lider_ministerio')
  const isObreiroMinisterio = is('obreiro_ministerio')
  const isObreiroEted       = is('obreiro_eted')
  const isAluno             = is('aluno')
  const isAssociado         = is('associado')
  const isHospitalidade     = is('hospitalidade')
  const isCozinha           = is('cozinha')
  const isManutencao        = is('manutencao')
  const canSeeGeneralFinance = isGeneralFinanceRole(role) || accumulatedRoles.some(r => isGeneralFinanceRole(r))
  const canSeeHospedagem    = userHasAnyRole(allRoles, HOSPEDAGEM_ROLES)
  // lider_eted/lider_ministerio estão em PESSOAS_ROLES (acesso a pessoas em
  // geral, ex. perfil individual visto de outro lugar), mas pessoas/page.tsx
  // redireciona esses dois pra fora do diretório geral (LGPD — ver comentário
  // lá) antes mesmo de renderizar. Sem essa exceção aqui, o item "Pessoas" do
  // menu aparecia pra eles e só servia pra bater o olho e cair direto em
  // Escolas/Ministérios — mesma exceção já feita em global-search.ts.
  const canSeePessoas       = userHasAnyRole(allRoles, PESSOAS_ROLES) && role !== 'lider_eted' && role !== 'lider_ministerio'
  const canSeeCozinha       = userHasAnyRole(allRoles, KITCHEN_ROLES)
  const canBuyMeals         = true
  const canSeeReservas      = isManagement || isHospitalidade || is('lider_eted') || isObreiroEted || isAluno || isAssociado || isLiderMinisterio || isObreiroMinisterio
  // Singular só quando a pessoa tem acesso a exatamente uma escola/um
  // ministério; com mais de um (ou nenhum), plural. Para a gestão o acesso é
  // a base toda, então a contagem é a de escolas/ministérios ativos da base.
  const ministeriosLabel = ministryCount === 1 ? 'Ministério' : 'Ministérios'
  const escolasLabel = schoolCount === 1 ? 'Escola' : 'Escolas'

  type AllItem = RegularNavItem & { show: boolean }
  const toItem = (i: AllItem): RegularNavItem => ({ href: i.href, label: i.label, icon: i.icon, alert: i.alert })
  const pick = (...ends: string[]) => (i: AllItem) => ends.some(e => i.href.endsWith(e))

  const all: AllItem[] = [
    { href: `/${slug}/dashboard`,    label: 'Início',           icon: 'dashboard',     show: true },
    { href: `/${slug}/calendario`,   label: 'Calendário',       icon: 'calendario',    show: true },
    { href: `/${slug}/pendentes`,    label: 'Pendentes',        icon: 'pendentes',     show: true, alert: hasPending },
    { href: `/${slug}/processos`,    label: 'Processos',        icon: 'processos',     show: isManagement, alert: hasProcessesAwaitingDh },
    { href: `/${slug}/balanco`,      label: 'Balanço',          icon: 'balanco',       show: isManagement },
    { href: `/${slug}/chat`,         label: 'Chat',             icon: 'chat',          show: true, alert: hasChatUnread },
    { href: `/${slug}/comunicacao`,  label: 'Comunicação',      icon: 'comunicacao',   show: role === 'lider_base' || role === 'superadmin' || is('comunicacao') },
    { href: `/${slug}/pessoas`,      label: 'Pessoas',          icon: 'pessoas',       show: canSeePessoas },
    { href: `/${slug}/presenca`,     label: 'Presença',         icon: 'presenca',      show: isManagement || is('secretaria') || is('hospitalidade') || isCozinha || is('lider_eted') || isObreiroEted || isLiderMinisterio || isObreiroMinisterio },
    { href: `/${slug}/escolas`,      label: escolasLabel,       icon: 'escolas',       show: isManagement || is('lider_eted') || isObreiroEted || hasSchoolLinks, alert: hasSchoolMessages },
    { href: `/${slug}/inscricoes`,   label: 'Inscrições',       icon: 'inscricoes',    show: isManagement || hasInscricoesScope },
    // Eventos: painel de inscrições + check-in + participantes de cada evento (credenciador vê só o check-in).
    { href: `/${slug}/eventos`,      label: 'Eventos',          icon: 'checkin',       show: hasCheckinAccess },
    { href: `/${slug}/ministerios`,  label: ministeriosLabel,   icon: 'ministerios',   show: isManagement || isLiderMinisterio || isObreiroMinisterio || isHospitalidade || isCozinha || isManutencao || is('secretaria') || hasMinistryLinks, alert: hasMinistryMessages },
    { href: `/${slug}/reservas`,     label: 'Reservas',         icon: 'reservas',      show: canSeeReservas, alert: hasReservationsPending },
    { href: `/${slug}/hospedagem`,   label: 'Hospedagem',       icon: 'hospedagem',    show: canSeeHospedagem },
    { href: `/${slug}/hospedagem/professores`, label: 'Professor Visitante', icon: 'professores', show: canSeeHospedagem || hasSchoolLinks },
    { href: `/${slug}/hospedagem/quartos`, label: 'Quartos',    icon: 'quartos',       show: canSeeHospedagem },
    { href: `/${slug}/hospedagem/lavanderia`, label: 'Lavanderia', icon: 'lavanderia', show: canSeeHospedagem && laundryEnabled },
    { href: `/${slug}/refeicoes`,    label: 'Minhas refeições', icon: 'refeicoes',     show: canBuyMeals },
    { href: `/${slug}/cozinha`,      label: 'Cozinha',          icon: 'cozinha',       show: canSeeCozinha },
    { href: `/${slug}/manutencao`,   label: 'Solicitações',     icon: 'solicitacoes',  show: true },
    { href: `/${slug}/financeiro`,   label: 'Financeiro',       icon: 'financeiro',    show: canSeeGeneralFinance },
    { href: `/${slug}/caixa`,        label: 'Caixa da área',    icon: 'caixa',         show: hasOwnCashScope },
    { href: `/${slug}/minhas-contas`, label: 'Minhas Contas',   icon: 'contas',        show: true },
    { href: `/${slug}/minha-lavanderia`, label: 'Minha Lavanderia', icon: 'minha-lavanderia', show: laundryEnabled },
    { href: `/${slug}/minha-carteirinha`, label: 'Minha Carteirinha', icon: 'carteirinha', show: idCardEnabled },
    { href: `/${slug}/meus-documentos`, label: 'Meus documentos', icon: 'documentos', show: hasOrgDocuments, alert: hasUnsignedDocuments },
    // Liberado pelo líder da base sem ter Financeiro nem Configurações: é o único caminho até a tela.
    { href: `/${slug}/financeiro/repasses`, label: 'Recebimentos e repasses', icon: 'financeiro', show: hasPaymentAccess && !canSeeGeneralFinance },
    { href: `/${slug}/configuracoes/pagamentos-inscricoes`, label: 'Recebimento das inscrições', icon: 'financeiro', show: hasPaymentAccess && !canSeeGeneralFinance && !isManagement },
    { href: `/${slug}/configuracoes`, label: 'Configurações',   icon: 'configuracoes', show: isManagement },
  ]

  const dropDisabledCard = (items: AllItem[]) => items.filter(i => (i.icon !== 'carteirinha' || idCardEnabled) && (i.icon !== 'documentos' || hasOrgDocuments))

  // Ramificações abaixo dão um menu restrito e fixo pro que o PAPEL PRINCIPAL
  // da pessoa (role) precisa — mas se ela também acumulou outras funções
  // (ministério com linked_role, extra_roles, role_accumulations), os itens
  // que essas funções liberam (i.show já considera o allRoles inteiro) são
  // somados ao final, sem repetir o que a lista restrita já tem. Assim o
  // menu cresce junto com as novas funções, mas continua evitando os itens
  // amplos (Pessoas, Financeiro, Configurações…) que o papel restrito sozinho
  // não deveria ter — esses só entram via os próprios show flags, que checam
  // isManagement (baseado só no papel principal) ou papéis específicos.
  const withAccumulatedExtras = (narrow: AllItem[]) => {
    const seen = new Set(narrow.map(i => i.href))
    const extras = all.filter(i => i.show && !seen.has(i.href))
    return [...narrow, ...extras]
  }

  if (role === 'hospitalidade') {
    const narrow = all.filter(pick('/dashboard', '/calendario', '/pendentes', '/inscricoes', '/presenca', '/pessoas', '/reservas', '/hospedagem', '/hospedagem/quartos', '/hospedagem/lavanderia', '/ministerios', '/manutencao', '/refeicoes', '/minhas-contas', '/minha-lavanderia', '/minha-carteirinha', '/meus-documentos'))
    return addPersonalSplit(dropDisabledCard(withAccumulatedExtras(narrow)).map(toItem))
  }

  if (role === 'cozinha') {
    const narrow = all.filter(pick('/dashboard', '/calendario', '/pendentes', '/cozinha', '/ministerios', '/manutencao', '/refeicoes', '/minhas-contas', '/minha-lavanderia', '/minha-carteirinha', '/meus-documentos'))
    return addPersonalSplit(dropDisabledCard(withAccumulatedExtras(narrow)).map(toItem))
  }

  if (role === 'manutencao') {
    const narrow = all.filter(pick('/dashboard', '/calendario', '/pendentes', '/manutencao', '/ministerios', '/refeicoes', '/minhas-contas', '/minha-lavanderia', '/minha-carteirinha', '/meus-documentos'))
    return addPersonalSplit(dropDisabledCard(withAccumulatedExtras(narrow)).map(toItem))
  }

  if (role === 'obreiro_ministerio') {
    const narrow = all.filter(pick('/dashboard', '/calendario', '/pendentes', '/presenca', '/ministerios', '/reservas', '/manutencao', '/refeicoes', '/minhas-contas', '/minha-lavanderia', '/minha-carteirinha', '/meus-documentos'))
    return addPersonalSplit(
      dropDisabledCard(withAccumulatedExtras(narrow)).map(toItem),
      new Set(['reservas', 'refeicoes', 'contas', 'carteirinha', 'minha-lavanderia', 'documentos']),
    )
  }

  if (role === 'obreiro_eted') {
    const narrow = all.filter(pick('/dashboard', '/calendario', '/pendentes', '/presenca', '/escolas', '/reservas', '/manutencao', '/refeicoes', '/minhas-contas', '/minha-lavanderia', '/minha-carteirinha', '/meus-documentos'))
    return addPersonalSplit(
      dropDisabledCard(withAccumulatedExtras(narrow)).map(toItem),
      new Set(['reservas', 'refeicoes', 'contas', 'carteirinha', 'minha-lavanderia', 'documentos']),
    )
  }

  if (role === 'aluno' || role === 'associado') {
    const narrow = all.filter(pick('/dashboard', '/calendario', '/pendentes', '/reservas', '/manutencao', '/refeicoes', '/minhas-contas', '/minha-lavanderia', '/minha-carteirinha', '/meus-documentos'))
    return addPersonalSplit(
      dropDisabledCard(withAccumulatedExtras(narrow)).map(toItem),
      new Set(['reservas', 'refeicoes', 'contas', 'carteirinha', 'minha-lavanderia', 'documentos']),
    )
  }

  return addPersonalSplit(all.filter(i => i.show).map(toItem))
}

const BOTTOM_BAR_LABELS: Record<string, string> = {
  'Minhas refeições': 'Refeições',
}

const BOTTOM_BAR_FOURTH_PRIORITY: Record<string, string[]> = {
  superadmin:          ['escolas'],
  admin_base:          ['escolas'],
  lider_base:          ['escolas'],
  dh:                  ['presenca'],
  hospitalidade:       ['hospedagem'],
  cozinha:             ['cozinha'],
  manutencao:          ['solicitacoes'],
  lider_eted:          ['inscricoes', 'escolas'],
  obreiro_eted:        ['inscricoes', 'escolas'],
  lider_ministerio:    ['ministerios'],
  obreiro_ministerio:  ['ministerios'],
}

function pickBottomBarItems(navItems: NavItem[], role: string): BottomBarItem[] {
  const regular = navItems.filter((i): i is RegularNavItem => !('divider' in i))
  const has = (icon: string) => regular.some(i => i.icon === icon)

  const fourthCandidates = BOTTOM_BAR_FOURTH_PRIORITY[role] ?? []
  const fourthTab = fourthCandidates.find(icon => has(icon)) ?? 'refeicoes'

  const priorities = ['dashboard', 'calendario', 'pendentes', fourthTab]

  const barItems: BottomBarItem[] = priorities
    .map(icon => regular.find(i => i.icon === icon))
    .filter((i): i is RegularNavItem => i != null)
    .map(i => ({
      href: i.href,
      label: BOTTOM_BAR_LABELS[i.label] ?? i.label,
      icon: i.icon,
      alert: i.alert,
    }))

  const barIcons = new Set(barItems.map(i => i.icon))
  const hasOverflowAlert = regular.some(i => !barIcons.has(i.icon) && i.alert)

  barItems.push({ href: '#more', label: 'Mais', icon: 'more', isMore: true, alert: hasOverflowAlert })

  return barItems
}

type Props = { children: React.ReactNode; params: Promise<{ slug: string }> }

export default async function SlugLayout({ children, params }: Props) {
  const { slug } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Login criado pelo import em massa de pessoas: senha padrão previsível,
  // troca obrigatória antes de qualquer outra tela do admin.
  const mustChangePassword = (user.user_metadata as Record<string, unknown> | null)?.must_change_password === true
  if (mustChangePassword) redirect(`/${slug}/primeiro-acesso`)

  const [{ data: org }, { data: orgUsers }] = await Promise.all([
    supabase
      .from('organizations')
      .select('id, name, active, logo_url, accent_color, department_assignments, role_accumulations, laundry_enabled, id_card_enabled')
      .eq('slug', slug)
      .single(),
    supabase
      .from('organization_users')
      .select('organization_id, roles(name), extra_roles, document_reminder_skips, organizations(slug, name)')
      .eq('user_id', user.id)
      .eq('active', true),
  ])

  if (!org || !org.active) notFound()

  const userOrgRows = (orgUsers ?? []) as unknown as Array<{
    organization_id: string | null
    roles: { name: string } | null
    extra_roles?: string[] | null
    document_reminder_skips?: number | null
    organizations: { slug: string; name: string } | null
  }>

  const sbAdmin = createAdminClient()
  const looseAdmin = asLooseClient(sbAdmin)
  const superadminRow = userOrgRows.find(row => row.roles?.name === 'superadmin')
  const supervisorRow = userOrgRows.find(row => row.roles?.name === 'supervisor_bases')
  const currentOrgRow = userOrgRows.find(row => row.organization_id === org.id)
  const realRole = superadminRow?.roles?.name ?? currentOrgRow?.roles?.name ?? supervisorRow?.roles?.name ?? ''
  const { data: supervisedIdsData } = supervisorRow
    ? await looseAdmin.rpc('supervised_base_ids', { target_user_id: user.id })
    : { data: [] }
  const supervisedIds = new Set(((supervisedIdsData ?? []) as Array<{ organization_id: string }>).map(row => row.organization_id))
  const canSuperviseCurrentOrg = supervisedIds.has(org.id)
  const preview = await getRolePreview(realRole)
  // Avisos, vínculos e menu: nada do próprio superadmin no "Visualizar como".
  const viewerId = previewViewerId(preview, user.id)
  const role = realRole === 'supervisor_bases' && canSuperviseCurrentOrg
    ? 'lider_base'
    : preview?.role ?? realRole
  const deptAssignments = (org.department_assignments as Record<string, string> | null)
    ?? { hospitalidade: 'hospitalidade', secretaria: 'secretaria' }
  const myDepartments = Object.entries(deptAssignments)
    .filter(([, assignedRole]) => assignedRole === role)
    .map(([department]) => department)

  const roleAccumulations = (org.role_accumulations as Record<string, string[]> | null) ?? {}
  const accumulatedRoles: string[] = roleAccumulations[role] ?? []
  const extraRoles: string[] = viewerId !== user.id ? [] : (currentOrgRow?.extra_roles as string[] | null) ?? []

  const [{ data: staffProfileForLinked }, { data: studentProfileForLinked }] = await Promise.all([
    sbAdmin
      .from('staff_profiles')
      .select('person_id')
      .eq('organization_id', org.id)
      .eq('user_id', viewerId)
      .maybeSingle(),
    sbAdmin
      .from('student_profiles')
      .select('person_id')
      .eq('organization_id', org.id)
      .eq('user_id', viewerId)
      .maybeSingle(),
  ])

  const personIdForLinked = staffProfileForLinked?.person_id

  const studentPersonId = studentProfileForLinked?.person_id ?? null

  // Cadastro em etapas (import em massa): candidatura própria ainda em
  // rascunho -> mostra o aviso "complete seu cadastro" no shell inteiro.
  // `reminder_skips` (migration 146) conta quantas vezes a pessoa já clicou
  // "Depois" — vinculado à candidatura (banco), não ao navegador, pra não se
  // perder ao trocar de dispositivo (a pessoa já está logada nessa hora).
  // O link do aviso renova o prazo do token (renewDraftFormTokens): quem voltou
  // depois de 30 dias caía em "link expirado" mesmo logado.
  let pendingProfileCompletion: { tipo: 'aluno' | 'obreiro'; table: 'school_applications' | 'staff_applications'; id: string; token: string; skipsUsed: number } | null = null
  // Rascunho de aluno e de obreiro: as duas consultas juntas (antes, a de
  // obreiro esperava a de aluno terminar).
  const [{ data: rascunhoAluno }, { data: rascunhoObreiroRow }] = await Promise.all([
    studentPersonId
      ? sbAdmin
        .from('school_applications')
        .select('id, token, reminder_skips, token_expires_at')
        .eq('person_id', studentPersonId)
        .eq('status', 'rascunho')
        .maybeSingle()
      : Promise.resolve({ data: null }),
    personIdForLinked
      ? sbAdmin
        .from('staff_applications')
        .select('id, token, reminder_skips, token_expires_at')
        .eq('person_id', personIdForLinked)
        .eq('status', 'rascunho')
        .maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  if (studentPersonId) {
    if (rascunhoAluno?.token) {
      await renewDraftFormTokens(sbAdmin, 'school_applications', [rascunhoAluno])
      pendingProfileCompletion = {
        tipo: 'aluno', table: 'school_applications', id: rascunhoAluno.id,
        token: rascunhoAluno.token, skipsUsed: rascunhoAluno.reminder_skips ?? 0,
      }
    }
  }
  if (!pendingProfileCompletion && personIdForLinked) {
    const rascunhoObreiro = rascunhoObreiroRow
    if (rascunhoObreiro?.token) {
      await renewDraftFormTokens(sbAdmin, 'staff_applications', [rascunhoObreiro])
      pendingProfileCompletion = {
        tipo: 'obreiro', table: 'staff_applications', id: rascunhoObreiro.id,
        token: rascunhoObreiro.token, skipsUsed: rascunhoObreiro.reminder_skips ?? 0,
      }
    }
  }

  async function skipProfileCompletionReminder() {
    'use server'
    if (!pendingProfileCompletion) return
    const db = createAdminClient()
    const { table, id } = pendingProfileCompletion
    const { data: current } = await db.from(table).select('reminder_skips').eq('id', id).maybeSingle()
    await db.from(table).update({ reminder_skips: (current?.reminder_skips ?? 0) + 1 }).eq('id', id)
  }

  const previewMinistryId = (preview?.role === 'lider_ministerio' || preview?.role === 'obreiro_ministerio' || preview?.asDhUnitLeader)
    ? preview.ministryId
    : null

  // Superadmin com preview preso a um ministério específico: os vínculos
  // reais do próprio superadmin (que pode não ter nenhum) não valem pro
  // menu — só a unidade escolhida importa, mesmo princípio de
  // `isSimulatingRole` em lib/auth/unit-access.ts (getMyMinistries),
  // replicado aqui porque esta consulta monta linkedRoles/myMinistryIds
  // pro nav sem passar por unit-access. Sem isso, itens do menu que
  // dependem de `linked_role` (ex. "Comunicação") ficavam escondidos
  // durante o preview — a query original ignorava a unidade escolhida e
  // olhava só os vínculos reais do superadmin logado. `ministries` como
  // objeto puro (não array) porque é assim que o PostgREST resolve esse
  // embed de verdade em runtime (FK de muitos-pra-um) — o `.map()` logo
  // abaixo já faz `as {...} | null` em cima disso, mesmo se o supabase-js
  // tipar como array por falta de schema gerado.
  const [{ data: leaderLinkedData }, { data: memberLinkedData }] = previewMinistryId
    ? await (async () => {
      const { data } = await sbAdmin
        .from('ministries')
        .select('id, linked_role')
        .eq('id', previewMinistryId)
        .eq('organization_id', org.id)
        .maybeSingle()
      const rows = data ? [{ ministry_id: data.id, ministries: { linked_role: data.linked_role } }] : []
      return [{ data: rows }, { data: [] as typeof rows }]
    })()
    : await Promise.all([
      sbAdmin
        .from('ministry_leaders')
        .select('ministry_id, ministries(linked_role)')
        .eq('user_id', viewerId)
        .eq('organization_id', org.id),
      personIdForLinked
        ? sbAdmin
          .from('ministry_members')
          .select('ministry_id, ministries(linked_role)')
          .eq('person_id', personIdForLinked)
          .eq('active', true)
        : Promise.resolve({ data: [] as Array<{ ministry_id: string; ministries: { linked_role: string | null } | null }> }),
    ])

  const linkedRoles = [
    ...(leaderLinkedData ?? []),
    ...(memberLinkedData ?? []),
  ]
    .map(r => (r.ministries as { linked_role: string | null } | null)?.linked_role)
    .filter((r): r is string => !!r)

  const allRoles = [role, ...accumulatedRoles, ...extraRoles, ...linkedRoles]

  if (realRole !== 'superadmin' && !currentOrgRow && !canSuperviseCurrentOrg) redirect('/login')

  // ── Contagem de pendências para o alerta no nav ─────────────
  const isManagementUser = isManagementRole(role)
  const isLiderMinisterio  = role === 'lider_ministerio'
  const isObreiroMinisterio = role === 'obreiro_ministerio'
  const isObreiroEted = role === 'obreiro_eted'
  const isAluno = role === 'aluno'
  const isAssociado = role === 'associado'
  const isHospitalidade    = allRoles.includes('hospitalidade')
  const isLiderEted        = role === 'lider_eted'
  const isSecretaria       = allRoles.includes('secretaria')
  const isManutencaoUser   = allRoles.includes('manutencao')
  const canBuyMeals        = true

  // Vínculos com escola/ministério, contagens pro singular/plural do menu e
  // acesso ao check-in: disparados aqui, rodam junto com os avisos abaixo.
  // Papel de departamento (hospitalidade/secretaria/cozinha/manutenção) tem
  // um ministério implícito via `linked_role` (no máx. 1 por organização)
  // que não passa por ministry_leaders/ministry_members — precisa entrar na
  // contagem pro singular/plural do item "Ministério(s)" bater com o mesmo
  // critério que `/ministerios` usa pra decidir se redireciona direto (só 1)
  // ou lista (2+).
  const unitCtx = { userId: viewerId, orgId: org.id, role, preview }
  const DEPT_ROLES_FOR_MINISTRY_LABEL = ['hospitalidade', 'secretaria', 'cozinha', 'manutencao']
  const isDeptRoleForMinistryLabel = DEPT_ROLES_FOR_MINISTRY_LABEL.includes(role)
  const isManagementForLabels = isManagementRole(role)
  const unitLinksPromise = Promise.all([
    getMySchools(unitCtx),
    getMyMinistries(unitCtx),
    isDeptRoleForMinistryLabel
      ? sbAdmin.from('ministries').select('id').eq('organization_id', org.id).eq('linked_role', role).maybeSingle().then(r => r.data)
      : Promise.resolve(null),
  ])
  const orgUnitCountsPromise: Promise<[number, number]> = isManagementForLabels
    ? Promise.all([
      sbAdmin.from('schools').select('id', { count: 'exact', head: true }).eq('organization_id', org.id).eq('active', true)
        .or('school_type.is.null,school_type.neq.evento').then(r => r.count ?? 0),
      sbAdmin.from('ministries').select('id', { count: 'exact', head: true }).eq('organization_id', org.id).eq('active', true).then(r => r.count ?? 0),
    ])
    : Promise.resolve([0, 0])
  // Menu "Eventos" (área própria — evento não aparece mais em Escolas): a
  // gestão sempre; quem é da equipe de algum evento cadastrado; e o
  // credenciador marcado num evento próximo.
  // Quem lidera um ministério ou uma escola também vê, para poder criar um
  // evento (organizado pelo ministério ou ligado à escola — migration 199).
  const checkinAccessPromise = isManagementForLabels ? Promise.resolve(true) : unitLinksPromise.then(async ([schools, ministries]) => {
    if (schools.some(sc => sc.isEvent || sc.link === 'lider') || ministries.some(m => m.link === 'lider')) return true
    const { listHubEvents } = await import('@/lib/events/eventHub')
    return (await listHubEvents(sbAdmin, unitCtx, schools.map(sc => sc.id)).catch(() => [])).length > 0
  })

  // Documentos da instituição que esta pessoa lê/assina. Falha aqui não pode
  // derrubar o sistema inteiro: sem resposta, só não mostra o aviso.
  const myDocumentsPromise: Promise<SubjectDocument[]> = (async () => {
    if (isSimulatingRole(preview)) return getSubjectDocuments(sbAdmin, { organizationId: org.id, audiences: await getPreviewAudiences(sbAdmin, preview) })
    const personIds = await getAccountPersonIds(sbAdmin, org.id, user.id, user.email ?? null)
    const audiences = await getPersonAudiences(sbAdmin, org.id, personIds)
    return getSubjectDocuments(sbAdmin, { organizationId: org.id, audiences, personIds })
  })().catch(e => { console.error('[org-documents] layout:', e); return [] })

  const paymentAccessPromise = canManagePayments(sbAdmin, { userId: viewerId, orgId: org.id, role, allRoles })

  // Cada aviso do menu é uma conta independente: vão todas juntas
  // (Promise.all) em vez de uma esperando a outra. Esse layout roda de novo a
  // cada carregamento completo, router.refresh() e Server Action, então a
  // fila de ~20 consultas pesava em toda ação do sistema.
  const pendingParts = await Promise.all([
    (async () => {
      if (!canBuyMeals) return 0
      const { data } = await sbAdmin.from('kitchen_meal_consumers')
        .select('purchase_group_id, payment_proof_requested_at, payment_proof_uploaded_at')
        .eq('organization_id', org.id)
        .eq('requested_by', viewerId)
        .eq('payment_status', 'pending')
        .not('payment_proof_requested_at', 'is', null)
      const purchasesNeedingProof = new Set((data ?? []).filter(row => {
        const requestedAt = row.payment_proof_requested_at
        const uploadedAt = row.payment_proof_uploaded_at
        return requestedAt && (!uploadedAt || new Date(requestedAt) > new Date(uploadedAt))
      }).map(row => row.purchase_group_id))
      return purchasesNeedingProof.size
    })(),

    (async () => {
      if (!(isManagementUser || isLiderEted)) return 0
      const [{ count: ic }, { count: sc }] = await Promise.all([
        sbAdmin.from('school_interest_forms')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id)
          .not('status', 'in', '("convertido","descartado")'),
        supabase.from('student_applications')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id)
          .in('status', ['pendente', 'em_analise']),
      ])
      return (ic ?? 0) + (sc ?? 0)
    })(),

    // Empréstimos pendentes de saída das unidades que a pessoa lidera (vínculo
    // real via school_leaders/ministry_leaders, cobre colíder também) — não
    // repete a contagem de isManagementUser, que já é org-wide.
    (async () => {
      if (!(!isManagementUser && (isLiderEted || isLiderMinisterio))) return 0
      const { getMySchools, getMyMinistries } = await import('@/lib/auth/unit-access')
      const [mySchools, myMinistries] = await Promise.all([
        getMySchools({ userId: viewerId, orgId: org.id, role, preview }),
        getMyMinistries({ userId: viewerId, orgId: org.id, role, preview }),
      ])
      const ledSchoolIds = mySchools.filter(s => s.link === 'lider').map(s => s.id)
      const ledMinistryIds = myMinistries.filter(m => m.link === 'lider').map(m => m.id)
      if (ledSchoolIds.length === 0 && ledMinistryIds.length === 0) return 0
      const [{ count: loanCount }, { count: schoolTransferCount }] = await Promise.all([
        sbAdmin.from('staff_loans')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id).eq('status', 'pendente')
          .or([
            ledSchoolIds.length > 0 ? `from_school_id.in.(${ledSchoolIds.join(',')})` : null,
            ledMinistryIds.length > 0 ? `from_ministry_id.in.(${ledMinistryIds.join(',')})` : null,
          ].filter(Boolean).join(',')),
        // Transferência de um ministério pra escola que a pessoa lidera (migration 184).
        ledSchoolIds.length > 0
          ? sbAdmin.from('ministry_transfers')
            .select('*', { count: 'exact', head: true })
            .eq('organization_id', org.id).eq('status', 'pendente_destino').in('to_school_id', ledSchoolIds)
          : Promise.resolve({ count: 0 }),
      ])
      return (loanCount ?? 0) + (schoolTransferCount ?? 0)
    })(),

    (async () => {
      if (!(!isManagementUser && isManutencaoUser)) return 0
      const { count } = await supabase.from('service_requests')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', org.id)
        .eq('target_department', 'manutencao')
        .in('status', ['pendente', 'em_analise'])
      return count ?? 0
    })(),

    (async () => {
      if (!(isManagementUser || isSecretaria)) return 0
      const { data } = await sbAdmin.from('kitchen_meal_consumers')
        .select('purchase_group_id')
        .eq('organization_id', org.id)
        .eq('payment_status', 'pending')
      return new Set((data ?? []).map(row => row.purchase_group_id)).size
    })(),

    (async () => {
      if (!isHospitalidade) return 0
      const { count } = await supabase.from('service_requests')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', org.id)
        .in('target_department', myDepartments.length > 0 ? myDepartments : ['hospitalidade'])
        .in('status', ['pendente', 'em_analise'])
      return count ?? 0
    })(),

    (async () => {
      if (!(!isManagementUser && !isHospitalidade && myDepartments.length > 0)) return 0
      const { count } = await supabase.from('service_requests')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', org.id)
        .in('target_department', myDepartments)
        .in('status', ['pendente', 'em_analise'])
      return count ?? 0
    })(),

    (async () => {
      if (!isLiderMinisterio) return 0
      const ministryId = preview?.role === 'lider_ministerio' ? preview.ministryId : null
      const { data: lm } = ministryId
        ? { data: { ministry_id: ministryId } }
        : await supabase.from('ministry_leaders').select('ministry_id').eq('user_id', viewerId).single()
      if (!lm?.ministry_id) return 0
      const [{ count: reqCount }, { count: transferCount }] = await Promise.all([
        supabase.from('ministry_pending_requests')
          .select('*', { count: 'exact', head: true })
          .eq('ministry_id', lm.ministry_id).eq('status', 'pendente'),
        sbAdmin.from('ministry_transfers')
          .select('*', { count: 'exact', head: true })
          .eq('to_ministry_id', lm.ministry_id).eq('status', 'pendente_destino'),
      ])
      return (reqCount ?? 0) + (transferCount ?? 0)
    })(),

    (async () => {
      if (!isObreiroMinisterio) return 0
      const ministryId = preview?.role === 'obreiro_ministerio' ? preview.ministryId : null
      if (!ministryId) return 0
      const { count } = await supabase.from('service_requests')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', org.id)
        .eq('requester_id', viewerId)
        .not('status', 'in', '("resolvido","rejeitado")')
      return count ?? 0
    })(),
  ])

  const isSuperAdmin = realRole === 'superadmin'
  const accentKey = (org as { accent_color?: string }).accent_color ?? 'laranja'
  const laundryEnabled = (org as { laundry_enabled?: boolean }).laundry_enabled ?? false

  // ── Mensagens novas no chat do ministério (desde a última visita) ──────────
  const muralSince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const myMinistryIds = [...new Set([
    ...(leaderLinkedData ?? []).map(r => r.ministry_id),
    ...(memberLinkedData ?? []).map(r => r.ministry_id),
  ])]

  // Área sem caixa próprio, mas com recebimentos pela base: o menu mostra o extrato (Caixa da área).
  const hasUnitReceipts = async (column: 'school_id' | 'ministry_id', id: string) => {
    const { data } = await sbAdmin.from('unit_receipts').select('id').eq('organization_id', org.id).eq(column, id).limit(1)
    return !!data?.length
  }
  const [
    managementCounts,
    reservationsPending,
    hasOwnCashScope,
    [{ data: previewSchools }, { data: previewMinistries }],
    hasMinistryMessages,
    hasSchoolMessages,
    { hasUnreadDM, geralConversation },
  ] = await Promise.all([
    // Empréstimos e transferências de obreiro não contam aqui pra gestão: têm
    // item próprio no menu (Processos), com alerta quando algo espera o DH.
    (async () => {
      if (!isManagementUser) return { pending: 0, awaitingDh: 0 }
      const { getProcessCounts } = await import('@/lib/processes')
      const [{ count: ac }, { count: mc }, { count: src }, processCounts] = await Promise.all([
        supabase.from('staff_applications')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id)
          .in('status', ['pendente', 'em_analise']),
        supabase.from('ministry_pending_requests')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id)
          .eq('status', 'pendente'),
        supabase.from('service_requests')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id)
          .in('status', ['pendente', 'em_analise']),
        getProcessCounts(org.id),
      ])
      return { pending: (ac ?? 0) + (mc ?? 0) + (src ?? 0), awaitingDh: processCounts.awaitingDh }
    })(),

    // ── Reservas pendentes (badge separado no nav) ─────────────────────────
    (async () => {
      if (isManagementUser) {
        const { count } = await sbAdmin.from('reservations')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id)
          .eq('status', 'pendente')
        return count ?? 0
      }
      if (isHospitalidade) {
        // Hospitalidade gerencia todo pedido, espaço e quarto (ver reservas/page.tsx).
        const { count } = await supabase.from('reservations')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id)
          .eq('status', 'pendente')
        return count ?? 0
      }
      if (isObreiroEted || isAluno || isAssociado) {
        const { count } = await supabase.from('reservations')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id)
          .eq('requested_by', viewerId)
          .eq('status', 'pendente')
        return count ?? 0
      }
      return 0
    })(),

    (async () => {
      if (role === 'lider_eted') {
        const schoolId = preview?.role === 'lider_eted'
          ? preview.schoolId
          : (await sbAdmin.from('school_leaders').select('school_id').eq('organization_id', org.id).eq('user_id', viewerId).limit(1).maybeSingle()).data?.school_id
        if (!schoolId) return false
        const { count } = await looseAdmin
          .from('finance_cash_scopes')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id)
          .eq('entity_type', 'school')
          .eq('school_id', schoolId)
          .eq('enabled', true)
        return (count ?? 0) > 0 || hasUnitReceipts('school_id', schoolId)
      }
      if (role === 'lider_ministerio') {
        const ministryId = preview?.role === 'lider_ministerio'
          ? preview.ministryId
          : (await sbAdmin.from('ministry_leaders').select('ministry_id').eq('organization_id', org.id).eq('user_id', viewerId).limit(1).maybeSingle()).data?.ministry_id
        if (!ministryId) return false
        const { count } = await looseAdmin
          .from('finance_cash_scopes')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', org.id)
          .eq('entity_type', 'ministry')
          .eq('ministry_id', ministryId)
          .eq('enabled', true)
        return (count ?? 0) > 0 || hasUnitReceipts('ministry_id', ministryId)
      }
      return false
    })(),

    isSuperAdmin
      ? Promise.all([
        sbAdmin.from('schools').select('id, name').eq('organization_id', org.id).eq('active', true).order('name'),
        sbAdmin.from('ministries').select('id, name').eq('organization_id', org.id).eq('active', true).order('name'),
      ])
      : Promise.resolve([{ data: [] as Array<{ id: string; name: string }> }, { data: [] as Array<{ id: string; name: string }> }]),

    (async () => {
      if (!(myMinistryIds.length > 0 && (isLiderMinisterio || allRoles.includes('obreiro_ministerio') || linkedRoles.length > 0))) return false
      const [{ data: reads }, { data: msgs }] = await Promise.all([
        sbAdmin.from('ministry_message_reads')
          .select('ministry_id, last_read_at')
          .eq('user_id', viewerId)
          .in('ministry_id', myMinistryIds),
        sbAdmin.from('ministry_messages')
          .select('ministry_id, created_at')
          .in('ministry_id', myMinistryIds)
          .neq('author_id', viewerId),
      ])
      const lastReadMap = new Map((reads ?? []).map(r => [r.ministry_id, r.last_read_at]))
      return (msgs ?? []).some(m => {
        const lastRead = lastReadMap.get(m.ministry_id)
        return !lastRead || new Date(m.created_at) > new Date(lastRead)
      })
    })(),

    (async () => {
      if (!(allRoles.includes('lider_eted') || allRoles.includes('obreiro_eted'))) return false
      const { count } = await sbAdmin.from('school_messages')
        .select('*', { count: 'exact', head: true })
        .eq('organization_id', org.id)
        .neq('author_id', viewerId)
        .gte('created_at', muralSince)
      return (count ?? 0) > 0
    })(),

    // Mensagem direta não-lida (Chat institucional) — mesmo critério de
    // last_read_at vs. mensagem de outra pessoa que o mural já usa acima.
    (async () => {
      const [{ data: myChatParts }, { data: geralConversation }] = await Promise.all([
        sbAdmin.from('chat_participants').select('conversation_id, last_read_at, muted').eq('user_id', viewerId),
        sbAdmin.from('chat_conversations').select('id').eq('organization_id', org.id).eq('kind', 'geral').maybeSingle(),
      ])
      // Conversa silenciada não acende o aviso (migration 154).
      const unmutedChatParts = (myChatParts ?? []).filter(p => !p.muted)
      if (unmutedChatParts.length === 0) return { hasUnreadDM: false, geralConversation }
      const convoIds = unmutedChatParts.map(p => p.conversation_id)
      const { data: dmMsgs } = await sbAdmin.from('chat_messages')
        .select('conversation_id, created_at').in('conversation_id', convoIds).neq('author_id', viewerId)
      const lastReadMap = new Map(unmutedChatParts.map(p => [p.conversation_id, p.last_read_at]))
      const hasUnreadDM = (dmMsgs ?? []).some(m => {
        const lastRead = lastReadMap.get(m.conversation_id)
        return !lastRead || new Date(m.created_at) > new Date(lastRead)
      })
      return { hasUnreadDM, geralConversation }
    })(),
  ])

  const pendingTotal = pendingParts.reduce((sum, n) => sum + n, 0) + managementCounts.pending
  const processesAwaitingDh = managementCounts.awaitingDh
  const hasPending = pendingTotal > 0
  // Mural de ministério/escola avisa no item do próprio ministério/escola
  // (é lá que o mural mora); o Chat avisa só de conversa não lida.
  const hasChatUnread = hasUnreadDM

  const idCardEnabled = (org as { id_card_enabled?: boolean }).id_card_enabled ?? false
  // Quem lidera/serve numa escola ou ministério por vínculo (não pelo papel
  // principal) também precisa do item no menu — ver lib/auth/unit-access.
  const [[mySchoolLinks, myMinistryLinks, deptMinistryForLabel], [orgSchoolCount, orgMinistryCount], hasCheckinAccess, myDocuments, hasPaymentAccess] = await Promise.all([
    unitLinksPromise, orgUnitCountsPromise, checkinAccessPromise, myDocumentsPromise, paymentAccessPromise,
  ])
  // Quem pediu para conversar com o DH não fica recebendo o aviso.
  const hasUnsignedDocuments = myDocuments.some(d => d.requiresSignature && d.status === 'pendente')
  async function skipDocumentsReminder() {
    'use server'
    const { data: { user: me } } = await (await createClient()).auth.getUser()
    if (!me) return
    const db = createAdminClient()
    const { data: current } = await db.from('organization_users').select('id, document_reminder_skips')
      .eq('organization_id', org!.id).eq('user_id', me.id).eq('active', true).limit(1).maybeSingle()
    if (current) await db.from('organization_users').update({ document_reminder_skips: (current.document_reminder_skips ?? 0) + 1 }).eq('id', current.id)
  }
  // Evento é área própria: ser da equipe de um evento não põe "Escolas" no menu.
  const mySchoolOnlyLinks = mySchoolLinks.filter(s => !s.isEvent)
  const hasSchoolLinks = mySchoolOnlyLinks.length > 0
  const hasMinistryLinks = myMinistryLinks.length > 0
  const ministryCount = isManagementForLabels ? orgMinistryCount : new Set([
    ...(deptMinistryForLabel?.id ? [deptMinistryForLabel.id] : []),
    ...myMinistryLinks.map(m => m.id),
  ]).size
  const schoolCount = isManagementForLabels ? orgSchoolCount : new Set(mySchoolOnlyLinks.map(s => s.id)).size
  // Inscrições no menu: gestão ou quem tem vínculo com escola (inscrições de
  // aluno). Quem só lidera ministério vê os mesmos candidatos no Quadro de
  // Obreiros do ministério (convidar + candidatos em andamento), então não
  // tem o item — decidido em 2026-12-18. A página /inscricoes continua
  // aberta pra ele pelos links de lá (detalhe do candidato, "Abrir Inscrições").
  // Quem responde pela hospitalidade vê em Inscrições só os pedidos de hospedagem.
  const hasInscricoesScope = mySchoolLinks.length > 0 || myDepartments.includes('hospitalidade')
  const navItems = buildNav(slug, role, [...accumulatedRoles, ...extraRoles, ...linkedRoles], hasPending, reservationsPending > 0, hasOwnCashScope, laundryEnabled, hasChatUnread, idCardEnabled, hasSchoolLinks, hasMinistryLinks, hasInscricoesScope, ministryCount, hasMinistryMessages, hasSchoolMessages, processesAwaitingDh > 0, hasCheckinAccess, schoolCount, myDocuments.length > 0, hasUnsignedDocuments, hasPaymentAccess)
  const bottomItems = pickBottomBarItems(navItems, role)

  // ── Menu de conta: tudo somado, sem alternância entre Pessoal/Administração ──
  // Chegou a existir um toggle de modo (cookie) que trocava o que aparecia na
  // sidebar — mas ele só filtrava a LISTA, não a navegação em si (dava pra
  // acabar numa tela de admin com a sidebar ainda em modo Pessoal, e
  // vice-versa, sem nada de fato "alternando"). Agora a sidebar sempre soma
  // tudo que o papel (+ funções acumuladas) libera, igual o "Ver tudo" já
  // fazia — só a organização em seções muda.
  const { universal, admin: adminNavItems, personal: personalNavItems } = splitNavByMode(navItems)
  const sidebarItems: NavItem[] = [
    ...universal,
    ...sectionize(adminNavItems),
    ...(personalNavItems.length ? [PESSOAL_DIVIDER, ...personalNavItems] : []),
  ]
  const allNavItemsFull = dropEmptySections(buildAllAppsItems(universal, adminNavItems, personalNavItems))
  const searchNavItems: NavItem[] = [
    ...allNavItemsFull,
    ...buildAreaSearchItems(slug, navItems, [role, ...accumulatedRoles, ...extraRoles, ...linkedRoles], hasPaymentAccess),
  ]

  const myOrgs = userOrgRows
    .map(r => r.organizations)
    .filter((o): o is { slug: string; name: string } => !!o)

  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>
  const displayName = [metadata.full_name, metadata.name, metadata.fullName, metadata.display_name]
    .find((v): v is string => typeof v === 'string' && v.trim().length > 0) ?? null
  const avatarUrl = typeof metadata.avatar_url === 'string' && metadata.avatar_url.trim().length > 0
    ? metadata.avatar_url
    : null

  return (
    <div className="flex flex-col h-dvh">
      <style>{`:root{${accentCssVars(accentKey)}}`}</style>
      <div className="shrink-0 h-[env(safe-area-inset-top)] bg-dark-950" />
      {isSuperAdmin && (
        <SuperAdminContextBar
          mode="admin"
          slug={slug}
          baseName={org.name}
          preview={preview}
          schools={(previewSchools ?? []) as Array<{ id: string; name: string }>}
          ministries={(previewMinistries ?? []) as Array<{ id: string; name: string }>}
        />
      )}
      <AppShell
        items={sidebarItems}
        bottomBarItems={bottomItems}
        subtitle={org.name}
        logoUrl={(org as { logo_url?: string | null }).logo_url ?? undefined}
        className="flex flex-1 min-h-0 overflow-hidden"
        allNavItems={allNavItemsFull}
        searchNavItems={searchNavItems}
        account={{
          name: displayName,
          email: user.email ?? '',
          avatarUrl,
          orgSlug: slug,
          orgName: org.name,
          orgs: myOrgs,
        }}
      >
        {children}
      </AppShell>
      <FeedbackButton />
      <Toaster
        position="top-right"
        richColors
        closeButton
        style={{ zIndex: 9999 }}
        offset={{ top: 'max(16px, env(safe-area-inset-top))' }}
        mobileOffset={{ top: 'max(16px, env(safe-area-inset-top))' }}
      />
      <Suspense>
        <FlashToast />
      </Suspense>
      <Suspense>
        <ScreenViewTracker />
        <BackTracker />
      </Suspense>
      <PushNotificationManager />
      <ChatDeliveryListener geralConversationId={geralConversation?.id ?? null} />
      {pendingProfileCompletion && (
        <CadastroIncompletoAlert
          href={pendingProfileCompletion.tipo === 'aluno'
            ? `/${slug}/formulario/${pendingProfileCompletion.token}`
            : `/${slug}/formulario-obreiro/${pendingProfileCompletion.token}`}
          skipsUsed={pendingProfileCompletion.skipsUsed}
          onSkip={skipProfileCompletionReminder}
        />
      )}
      {/* Um aviso por vez: com cadastro em rascunho, as assinaturas são a última etapa dele. */}
      {!pendingProfileCompletion && !preview && currentOrgRow && hasUnsignedDocuments && (
        <CadastroIncompletoAlert
          variant="documentos"
          href={`/${slug}/meus-documentos`}
          skipsUsed={currentOrgRow.document_reminder_skips ?? 0}
          onSkip={skipDocumentsReminder}
        />
      )}
    </div>
  )
}
