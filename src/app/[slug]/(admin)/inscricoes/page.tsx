import { createAdminClient } from '@/lib/supabase/admin'
import { fillMissingPfCodes } from '@/lib/background-checks/certidaoCode'
import { isReadmission } from '@/lib/staff/obreiroPendencias'
import { getStaffRequestsByIds, OPINION_LABELS } from '@/lib/students/staffRequest'
import { createClient } from '@/lib/supabase/server'
import { Header } from '@/components/layout/Header'
import { notFound, redirect } from 'next/navigation'
import { NovaPreInscricaoButton, NovaPreInscricaoObreiroButton } from './InscricoesModals'
import { EnviarFormularioObreiroDiretoButton } from '@/components/inscricoes/EnviarFormularioObreiroDiretoButton'
import { StaffInviteCard } from '@/components/staff/StaffInviteCard'
import { getInviteLinkAction } from '@/lib/staff/inviteLinkActions'
import { getActiveInviteLinks } from '@/lib/staff/inviteLinks'
import { getOrCreateShortLink } from '@/lib/shortLinks'
import { getEmailQuota } from '@/lib/email/getEmailQuota'
import { getRolePreview } from '@/lib/role-preview'
import { getMySchools, getMyMinistries, getLinkedMinistryIds, type LinkedSchool, type LinkedMinistry } from '@/lib/auth/unit-access'
import { Suspense } from 'react'
import { ScrollHighlight } from '@/components/ui/ScrollHighlight'
import { SCHOOL_APPLICATION_TYPES, participantNoun } from '@/lib/schools'
import { enrollStudent } from '@/lib/students/enrollStudent'
import { checkClassCategoryQuota } from '@/lib/students/classCapacity'
import { enrollLodgingSpouse } from '@/lib/students/enrollLodgingSpouse'
import { ServirLinkCard } from './ServirLinkCard'
import { InscricaoLinkCard } from './InscricaoLinkCard'
import { MinistryLinkCard } from './MinistryLinkCard'
import { InscricoesList } from './InscricoesList'
import { HospedagemInscricoesList } from './HospedagemInscricoesList'
import { getHospedagemInscricoes } from '@/lib/hospedagemInscricoes'
import { getApplicationTurns, turnForLeaders, type ApplicationTurn } from '@/lib/staff/applicationTurns'
import { criarPreInscricaoManual, criarPreInscricaoObreiroManual } from './actions'
import { getPeopleFinanceSummaries, type PersonFinanceSummary } from '@/lib/finance/personFinanceStatus'
import { notifyFinancePendency } from '@/lib/finance/notifyFinancePendency'
import { isCheckOpen } from '@/lib/background-checks/documents'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ tab?: string; etapa?: string; q?: string; flash_success?: string; unidade?: string; turma?: string; vez?: string; highlight?: string }>
}

type FamilyGroupInfo = {
  role: 'responsavel' | 'conjuge' | 'filho' | 'dependente'
  responsavelNome: string
  /** Total de pessoas na família (responsável + familiares). */
  size: number
  /** Nomes dos outros da família — pro pedido de hospedagem do responsável. */
  otherNames: string[]
}

type InscricaoItem = {
  id: string
  turn?: ApplicationTurn
  tipo: 'pre_inscricao' | 'aluno' | 'obreiro' | 'pre_inscricao_obreiro'
  tipoLabel: string
  tipoColor: string
  nome: string
  email: string | null
  phone: string | null
  escola: string | null
  schoolId: string | null
  schoolType?: string | null
  turma: string | null
  classId: string | null
  mensagem: string | null
  status: string
  notes: string | null
  criadoEm: string
  diasAberto: number
  diasNaEtapaAtual: number
  personId: string | null
  ministryId?: string | null
  hasLogin?: boolean
  applicationId?: string | null
  staffApplicationId?: string | null
  hasFormData?: boolean
  bgCheckSummary?: BgCheckSummary | null
  backgroundChecks?: BackgroundCheckRow[]
  assumedByName?: string | null
  createdByName?: string | null
  /** Entrou pelo link fixo da unidade (lib/staff/inviteLinks), não por convite individual. */
  viaInviteLink?: boolean
  refSummary?: RefSummary | null
  pastorSkipped?: boolean
  amigoSkipped?: boolean
  hospedagemSkipped?: boolean
  /** Etapas avançadas manualmente pelo DH (pipeline_stage_advances). */
  advancedStages?: string[]
  hospedagemResolved?: boolean
  hospedagemStatus?: string | null
  hospedagemArrivalDate?: string | null
  hospedagemDepartureDate?: string | null
  candidateArrivalDate?: string | null
  candidateDepartureDate?: string | null
  lodgingSpouseName?: string | null
  /** Inscrição de família do formulário de evento (school_applications.group_id). */
  familyGroup?: FamilyGroupInfo | null
  /** Inscrição de evento na lista de espera (não ocupa vaga). */
  waitlist?: boolean
  financeSummary?: PersonFinanceSummary | null
  /** Pré-inscrição que veio do pedido de um aluno da ETED (migration 178), com o parecer do líder da escola. */
  studentRequest?: StudentRequestInfo | null
}

type StudentRequestInfo = { opinion: string; opinionLabel: string; comment: string | null; leaderName: string | null; schoolName: string | null; className: string | null; leaderAt: string | null }

type BackgroundCheckRow = { id: string; check_type: string; country: string | null; status: string; issued_at: string | null; expires_at: string | null; notes: string | null; flagged_concern: boolean; document_path?: string | null; document_name?: string | null; document_mime?: string | null; document_size?: number | null; document_code?: string | null }

type BgCheckSummary = { total: number; pendentes: number; reprovados: number; flagged: number; expirados: number }
type RefEntry = { status: string; data: Record<string, string> | null; reviewed?: boolean }
type RefSummary = { pastor: RefEntry | null; amigo: RefEntry | null }

type HistoricoItem = {
  id: string
  tipo: string
  nome: string
  escola: string | null
  schoolId: string | null
  ministryId: string | null
  motivo: string
  recusadoPor: string | null
  recusadoPorId: string | null
  status: string
  criadoEm: string
  recusadoEm: string
}

function daysAgo(dateStr: string) {
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24))
}
const isFinalizado = (s: string) => ['convertido','aprovado','descartado','reprovado','cancelado','excluido'].includes(s)

type InscricaoWriteScope = {
  canWrite: boolean
  canWriteObreiro: boolean
  isManagement: boolean
  leaderSchoolIds: string[]
  leaderMinistryIds: string[]
  linkedMinistryIds: string[]
}

// Mesma regra que decide se o botão Recusar/Excluir aparece (InscricoesList:
// canWriteObreiro nas trilhas de obreiro, canWriteItem nas de aluno), somada
// ao filtro de visibilidade (inScope). A server action recebe o id do
// cliente — sem revalidar aqui, quem lidera o Seminário conseguia recusar ou
// excluir uma inscrição da DTS só mandando o id dela.
function canOperateInscricao(scope: InscricaoWriteScope, tipo: string, schoolId: string | null, ministryId: string | null) {
  if (tipo === 'pre_inscricao_obreiro' || tipo === 'obreiro') {
    if (!scope.canWriteObreiro) return false
    if (scope.isManagement) return true
    if (schoolId && scope.leaderSchoolIds.includes(schoolId)) return true
    if (ministryId && (scope.leaderMinistryIds.includes(ministryId) || scope.linkedMinistryIds.includes(ministryId))) return true
    // Sem destino (nem escola nem ministério) é do DH — nenhum líder opera.
    return false
  }
  if (scope.canWrite) return true
  return !!schoolId && scope.leaderSchoolIds.includes(schoolId)
}

// Líder de ETED/escola e líder de ministério não encaminham direto (só o
// DH faz isso) — eles SOLICITAM, via service_requests (mesma tabela já
// usada pra hospedagem), e o DH resolve depois em /pendentes usando o
// encaminhar que já existe. Mesmo nível de checagem de papel que
// assertCanRequestHospedagem já usa nos arquivos irmãos (só papel, sem
// verificar posse do item específico — createAdminClient ignora RLS, então
// sem isso qualquer usuário autenticado poderia forjar uma solicitação).
// Precisa ficar no nível do módulo (fora do componente da página): uma
// função aninhada chamada de dentro de uma 'use server' action é tratada
// como valor de closure a serializar pro client, e como ela mesma não é
// 'use server', o Next.js quebra com "Functions cannot be passed directly
// to Client Components".
async function assertCanRequestTransfer(organizationId: string) {
  const authClient = await createClient()
  const { data: { user: actingUser } } = await authClient.auth.getUser()
  if (!actingUser) throw new Error('unauthorized')
  const { data: orgUsersRows } = await authClient
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', actingUser.id)
    .eq('active', true)
  const memberships = (orgUsersRows ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const role = memberships.find(m => m.roles?.name === 'superadmin')?.roles?.name
    ?? memberships.find(m => m.organization_id === organizationId)?.roles?.name
    ?? ''
  if (!['superadmin', 'admin_base', 'lider_base', 'dh', 'lider_eted', 'lider_ministerio'].includes(role)) throw new Error('forbidden')
  return { userId: actingUser.id, role }
}

function getUserDisplayName(user: { email?: string; user_metadata?: Record<string, unknown> } | null | undefined) {
  const metadata = user?.user_metadata ?? {}
  const name = metadata.full_name ?? metadata.name
  return typeof name === 'string' && name.trim() ? name : user?.email ?? null
}

type OpenClassOption = {
  id: string
  school_id: string
  name: string
  starts_at: string | null
  schools: { name: string } | null
}

export default async function InscricoesPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { tab = 'todas', etapa = 'todas', q, unidade, turma: turmaFilter, vez, highlight } = await searchParams

  const supabase = await createClient()
  const { data: org } = await supabase.from('organizations').select('id, staff_friend_reference_required, department_assignments').eq('slug', slug).single()
  if (!org) notFound()

  const sb = createAdminClient()
  const orgId = org.id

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

  const isManagement = ['superadmin', 'admin_base', 'lider_base', 'dh'].includes(userRole)
  const canWrite = ['superadmin', 'admin_base', 'dh'].includes(userRole)

  // Fora da gestão, o escopo vem dos VÍNCULOS da pessoa (lib/auth/unit-access),
  // não do papel principal — quem lidera a escola X e o ministério Y vê e age
  // sobre as inscrições dos dois, seja qual for o papel:
  //   • escolas que lidera → inscrições de aluno e de obreiro dessas escolas (com escrita)
  //   • escolas em que é obreiro → inscrições de aluno dessas escolas (só leitura)
  //   • ministérios que lidera → inscrições de obreiro desses ministérios
  // Inscrição de obreiro SEM destino é só da gestão (DH) — nenhum líder vê:
  // separação rigorosa por unidade, senão um líder vê candidato de outra área.
  // Sem nenhum desses vínculos não há o que ver aqui. A Hospitalidade cuida de
  // estrutura, não do processo seletivo: vê só os pedidos de hospedagem das
  // inscrições (HospedagemInscricoesList), sem contato, respostas nem antecedentes.
  const unitCtx = { userId: user?.id ?? '', orgId, role: userRole, preview }
  const [mySchools, myMinistries]: [LinkedSchool[], LinkedMinistry[]] = isManagement
    ? [[], []]
    : await Promise.all([getMySchools(unitCtx), getMyMinistries(unitCtx)])
  const leaderSchoolIds = mySchools.filter(s => s.link === 'lider').map(s => s.id)
  const viewAlunoSchoolIds = mySchools.map(s => s.id)
  const leaderMinistryIds = myMinistries.filter(m => m.link === 'lider').map(m => m.id)
  // Ministério vinculado às escolas que lidera (mesmo time — ver
  // getLinkedMinistryIds): entra só no escopo das inscrições de OBREIRO com
  // destino nele; não conta como "lidera ministério" pro resto da tela.
  const linkedMinistryIds = isManagement ? [] : await getLinkedMinistryIds(orgId, leaderSchoolIds)

  // Mesma regra de Pendentes: o papel ou quem a base pôs no lugar da hospitalidade.
  const deptAssignments = (org as { department_assignments?: Record<string, string> | null }).department_assignments ?? { hospitalidade: 'hospitalidade' }
  const answersLodging = !isManagement && !!userRole && (userRole === 'hospitalidade' || deptAssignments.hospitalidade === userRole)
  const lodgingList = answersLodging
    ? <HospedagemInscricoesList slug={slug} rows={await getHospedagemInscricoes(sb, orgId)} />
    : null
  if (!isManagement && viewAlunoSchoolIds.length === 0 && leaderMinistryIds.length === 0) {
    if (!lodgingList) redirect(`/${slug}/dashboard`)
    return (
      <>
        <Header title="Inscrições" />
        <main className="p-4 md:p-6">{lodgingList}</main>
      </>
    )
  }

  // Busca já, junto com o resto da tela; só é usada lá embaixo.
  const turnsPromise = getApplicationTurns(sb, orgId, slug)
  turnsPromise.catch(() => {})

  // Escopo de ESCRITA em escolas (null = gestão, sem restrição).
  const allowedSchoolIds: string[] | null = isManagement ? null : leaderSchoolIds
  const canWriteEted = leaderSchoolIds.length > 0
  // lider_base fica de fora de canWrite de propósito (vê tudo, mas não opera
  // aprovação/recusa/finalização — ver permissions.ts), só que "enviar
  // formulário direto"/link de pré-inscrição de obreiro é um convite pra
  // alguém de fora, não uma decisão do processo seletivo: é o mesmo tipo de
  // carve-out que "atribui líderes" já tem pra esse papel, então entra aqui
  // à parte em vez de em canWrite.
  const canWriteObreiro = canWrite || userRole === 'lider_base' || leaderMinistryIds.length > 0 || canWriteEted
  // Só tem ministério no escopo: esconde o fluxo de aluno e, com um único
  // ministério, fixa o destino do formulário de obreiro nele.
  const onlyMinistryScope = !isManagement && viewAlunoSchoolIds.length === 0
  const fixedMinistryId = onlyMinistryScope && leaderMinistryIds.length === 1 ? leaderMinistryIds[0] : null
  // Capturado pelas server actions (valor serializável, vai criptografado).
  const writeScope: InscricaoWriteScope = { canWrite, canWriteObreiro, isManagement, leaderSchoolIds, leaderMinistryIds, linkedMinistryIds }

  const isAlunoTipo = (tipo: string) => tipo === 'pre_inscricao' || tipo === 'aluno'
  const inScope = (tipo: string, schoolId?: string | null, ministryId?: string | null) => {
    if (isManagement) return true
    if (isAlunoTipo(tipo)) return !!schoolId && viewAlunoSchoolIds.includes(schoolId)
    if (schoolId && leaderSchoolIds.includes(schoolId)) return true
    if (ministryId && (leaderMinistryIds.includes(ministryId) || linkedMinistryIds.includes(ministryId))) return true
    // Candidatura de obreiro sem destino: só a gestão (DH) vê — ver acima.
    return false
  }

  let openClassesQuery = sb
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
  const openClasses = (openClassesRaw ?? []) as unknown as OpenClassOption[]

  // ── Server actions ─────────────────────────────────────────────────────────

  async function updateStatus(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const db = adm()
    const tipo = formData.get('tipo') as string
    const id   = formData.get('id') as string
    const status = formData.get('status') as string
    const now  = new Date().toISOString()
    if (tipo === 'pre_inscricao') {
      await db.from('school_interest_forms').update({ status, responded_at: now }).eq('id', id)
    } else if (tipo === 'pre_inscricao_obreiro') {
      await db.from('staff_interest_forms').update({ status, responded_at: now }).eq('id', id)
    } else if (tipo === 'aluno') {
      await db.from('student_applications').update({ status, reviewed_at: now }).eq('id', id)
    } else {
      await db.from('staff_applications').update({ status, reviewed_at: now }).eq('id', id)
    }
    const { redirect: redir } = await import('next/navigation')
    const label = status === 'em_contato' ? 'Marcado como Em contato' : status === 'em_analise' ? 'Marcado como Em análise' : 'Status atualizado'
    const tabRedirect = (tipo === 'pre_inscricao' || tipo === 'aluno') ? 'aluno' : 'obreiro'
    const etapaRedirect = (tipo === 'pre_inscricao' || tipo === 'pre_inscricao_obreiro') ? 'pre_inscricao' : 'candidatura'
    redir(`/${slug}/inscricoes?tab=${tabRedirect}&etapa=${etapaRedirect}&flash_success=${encodeURIComponent(label)}`)
  }

  async function assumirPreInscricaoObreiro(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const { createClient } = await import('@/lib/supabase/server')
    const { redirect: redir } = await import('next/navigation')
    const db = adm()
    const authClient = await createClient()
    const id = formData.get('id') as string
    const orgIdForm = formData.get('org_id') as string
    if (!id || !orgIdForm) return

    const { data: { user } } = await authClient.auth.getUser()
    const { data: orgUsers } = await authClient
      .from('organization_users')
      .select('organization_id, roles(name)')
      .eq('user_id', user?.id ?? '')
      .eq('active', true)
    const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
    const role = memberships.find(row => row.roles?.name === 'superadmin')?.roles?.name
      ?? memberships.find(row => row.organization_id === orgIdForm)?.roles?.name
      ?? ''
    if (!user || !['superadmin', 'admin_base', 'dh'].includes(role)) return

    const { data: current } = await db.from('staff_interest_forms').select('status').eq('id', id).single()

    await db.from('staff_interest_forms').update({
      assumed_by: user.id,
      assumed_at: new Date().toISOString(),
      // Assumir a conversa é o próprio início do contato — evita que a pill
      // continue mostrando "Aguardando contato" depois que alguém já assumiu.
      ...(current?.status === 'pendente' ? { status: 'em_contato' } : {}),
    }).eq('id', id)

    redir(`/${slug}/inscricoes?tab=obreiro&flash_success=${encodeURIComponent('Conversa assumida pelo DH')}`)
  }

  async function recusar(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const { createClient } = await import('@/lib/supabase/server')
    const db = adm()
    const authClient = await createClient()
    const { data: { user } } = await authClient.auth.getUser()
    const tipo   = formData.get('tipo') as string
    const id     = formData.get('id') as string
    const reason = (formData.get('reason') as string)?.trim()
    // 'recusa' = candidato avaliado e não aceito; 'exclusao' = o cadastro em
    // si é que está errado (duplicata, engano) — motivos diferentes, então
    // status diferente, mas o resto do fluxo (motivo obrigatório, cancela
    // pendência de hospedagem, vai pro histórico) é o mesmo.
    const kind   = (formData.get('kind') as string) === 'exclusao' ? 'exclusao' : 'recusa'
    const decisionNote = (formData.get('decision_note') as string | null)?.trim() || null
    const decisionNoteShared = formData.get('decision_note_shared') === 'on'
    if (!reason) return
    {
      const isObreiroTrack = tipo === 'pre_inscricao_obreiro' || tipo === 'obreiro'
      const table = tipo === 'pre_inscricao' ? 'school_interest_forms'
        : tipo === 'aluno' ? 'student_applications'
        : tipo === 'pre_inscricao_obreiro' ? 'staff_interest_forms'
        : 'staff_applications'
      const { data: target } = await db.from(table)
        .select(isObreiroTrack ? 'school_id, ministry_id' : 'school_id')
        .eq('id', id)
        .eq('organization_id', orgId)
        .maybeSingle()
      const t = target as unknown as { school_id: string | null; ministry_id?: string | null } | null
      if (!t || !canOperateInscricao(writeScope, tipo, t.school_id, t.ministry_id ?? null)) {
        throw new Error('Sem permissão para recusar/excluir esta inscrição.')
      }
    }
    const now = new Date().toISOString()
    const { data: orgRowForEmail } = await db.from('organizations').select('name').eq('id', orgId).maybeSingle()
    const organizationName = orgRowForEmail?.name ?? 'Organização'
    if (tipo === 'pre_inscricao') {
      const status = kind === 'exclusao' ? 'excluido' : 'descartado'
      const { data: row, error } = await db.from('school_interest_forms')
        .update({ status, refusal_reason: reason, responded_at: now, reviewed_at: now, reviewed_by: user?.id ?? null, decision_note: decisionNote, decision_note_shared: decisionNoteShared })
        .eq('id', id)
        .select('email, full_name, school_id, language, schools(name, contact_email)')
        .single()
      if (error?.code === 'PGRST204') {
        await db.from('school_interest_forms')
          .update({ status, refusal_reason: reason, responded_at: now })
          .eq('id', id)
      }
      const escola = row?.schools as unknown as { name: string; contact_email: string | null } | null
      if (decisionNoteShared && row?.email && escola?.contact_email) {
        const { sendRejectionEmail } = await import('@/lib/email/sendRejectionEmail')
        sendRejectionEmail({
          to: row.email, candidateName: row.full_name, organizationName, schoolName: escola.name,
          replyTo: escola.contact_email, organizationId: orgId, schoolId: row.school_id ?? '',
          decisionNote, language: (row as unknown as { language?: string }).language,
        }).catch(() => {})
      }
      // Pessoa saiu do processo de entrada — cancela pendência de hospedagem
      // (se existir) ligada à candidatura desse aluno, mesmo padrão do obreiro.
      const { data: alunoApps } = await db.from('school_applications').select('id').eq('interest_form_id', id)
      const alunoAppIds = (alunoApps ?? []).map(a => a.id)
      // Quem tinha inscrição própria e foi vinculado à família volta a ser individual.
      const { releaseLinkedMembers } = await import('@/lib/events/familyLink')
      await releaseLinkedMembers(db, alunoAppIds)
      // Inscrição de família (formulário de evento): mesma decisão pros familiares.
      if (formData.get('group_too') === 'on') {
        const { refuseFamilyMembers } = await import('@/lib/students/approveFamily')
        alunoAppIds.push(...await refuseFamilyMembers({ organizationId: orgId, responsibleInterestFormId: id, status, reason, reviewedBy: user?.id ?? null }))
      }
      if (alunoAppIds.length > 0) {
        const { revokeEventTickets } = await import('@/lib/events/tickets')
        await revokeEventTickets(db, alunoAppIds, kind === 'exclusao' ? 'Inscrição excluída' : 'Inscrição recusada')
        await db.from('service_requests')
          .update({ status: 'rejeitado', reviewed_at: now, reviewed_by: user?.id ?? null })
          .in('school_application_id', alunoAppIds)
          .eq('request_type', 'hospedagem_aluno')
          .in('status', ['pendente', 'em_analise', 'em_andamento'])
      }
    } else if (tipo === 'pre_inscricao_obreiro') {
      await db.from('staff_interest_forms')
        .update({ status: kind === 'exclusao' ? 'excluido' : 'descartado', refusal_reason: reason, responded_at: now, reviewed_at: now, reviewed_by: user?.id ?? null })
        .eq('id', id)
    } else if (tipo === 'aluno') {
      const { data: row } = await db.from('student_applications')
        .update({ status: kind === 'exclusao' ? 'excluido' : 'reprovado', refusal_reason: reason, reviewed_at: now, reviewed_by: user?.id ?? null, decision_note: decisionNote, decision_note_shared: decisionNoteShared })
        .eq('id', id)
        .select('person_id, school_id, people(full_name), schools(name, contact_email)')
        .single()
      const escola = row?.schools as unknown as { name: string; contact_email: string | null } | null
      if (decisionNoteShared && row?.person_id && escola?.contact_email) {
        const { data: contact } = await db.from('person_contacts')
          .select('value').eq('person_id', row.person_id).eq('type', 'email')
          .order('is_primary', { ascending: false }).limit(1).maybeSingle()
        if (contact?.value) {
          // student_applications não guarda idioma — melhor esforço via a
          // pré-inscrição mais recente da mesma pessoa nessa escola.
          const { data: interestForm } = await db.from('school_interest_forms')
            .select('language').eq('person_id', row.person_id).eq('school_id', row.school_id ?? '')
            .order('created_at', { ascending: false }).limit(1).maybeSingle()
          const { sendRejectionEmail } = await import('@/lib/email/sendRejectionEmail')
          sendRejectionEmail({
            to: contact.value,
            candidateName: (row.people as unknown as { full_name: string } | null)?.full_name ?? 'Candidato',
            organizationName,
            schoolName: escola.name, replyTo: escola.contact_email, organizationId: orgId,
            schoolId: row.school_id ?? '', decisionNote, language: interestForm?.language,
          }).catch(() => {})
        }
      }
    } else {
      const status = kind === 'exclusao' ? 'excluido' : 'reprovado'
      const { error } = await db.from('staff_applications')
        .update({ status, refusal_reason: reason, reviewed_at: now, reviewed_by: user?.id ?? null })
        .eq('id', id)
      if (error?.code === 'PGRST204') {
        await db.from('staff_applications')
          .update({ status, reviewed_at: now, reviewed_by: user?.id ?? null })
          .eq('id', id)
      }
      // Pessoa saiu do processo de entrada — cancela a pendência de
      // hospedagem (se existir) pra parar de ocupar a fila da hospitalidade
      // e a necessidade de quarto/alojamento associada a ela.
      await db.from('service_requests')
        .update({ status: 'rejeitado', reviewed_at: now, reviewed_by: user?.id ?? null })
        .eq('staff_application_id', id)
        .eq('request_type', 'hospedagem_obreiro')
        .in('status', ['pendente', 'em_analise', 'em_andamento'])
    }
    // Note: router.refresh() is called in RecusarModal client component
  }

  async function aprovar(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const db = adm()
    const { createClient } = await import('@/lib/supabase/server')
    const authClient = await createClient()
    const tipo      = formData.get('tipo') as string
    const id        = formData.get('id') as string
    const email     = (formData.get('email') as string | null)?.toLowerCase() ?? ''
    const personIdI = formData.get('person_id') as string | null
    const orgIdForm = formData.get('org_id') as string
    const classId   = formData.get('class_id') as string | null
    const decisionNote = (formData.get('decision_note') as string | null)?.trim() || null
    const decisionNoteShared = formData.get('decision_note_shared') === 'on'
    const now       = new Date().toISOString()
    const { data: { user: actingUser } } = await authClient.auth.getUser()

    if (tipo !== 'obreiro' && !classId) return

    type ClassRowData = { id: string; name: string; starts_at: string | null; school_id: string; schools: { name: string; organization_id: string; school_type: string; contact_email: string | null } }
    let approvedClassRow: ClassRowData | null = null

    if (tipo !== 'obreiro' && classId) {
      const { data: orgUsers } = await authClient
        .from('organization_users')
        .select('organization_id, roles(name)')
        .eq('user_id', actingUser?.id ?? '')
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
        .select('id, name, starts_at, school_id, schools!inner(name, organization_id, school_type, contact_email)')
        .eq('id', classId)
        .eq('active', true)
        .eq('registrations_open', true)
        .eq('schools.organization_id', orgIdForm)
        .in('schools.school_type', [...SCHOOL_APPLICATION_TYPES])
        .single()
      if (!classRow) return
      approvedClassRow = classRow as unknown as ClassRowData

      if (role === 'lider_eted') {
        const { data: leaderLink } = await db
          .from('school_leaders')
          .select('id')
          .eq('organization_id', orgIdForm)
          .eq('user_id', actingUser?.id ?? '')
          .eq('school_id', approvedClassRow.school_id)
          .maybeSingle()
        if (!leaderLink) return
      }
    }

    let personId = personIdI || null
    if (!personId && email) {
      const { data: contact } = await db.from('person_contacts').select('person_id')
        .eq('type', 'email').eq('value', email).maybeSingle()
      personId = contact?.person_id ?? null
    }
    let spouseEnrolledName: string | null = null
    let familyApproved: string[] = []
    if (personId && classId) {
      let candidateAppId: string | null = null
      if (tipo === 'pre_inscricao') {
        const { data: candidateApp } = await db
          .from('school_applications')
          .select('id, form_data')
          .eq('interest_form_id', id)
          .maybeSingle()
        candidateAppId = candidateApp?.id ?? null
        if (candidateAppId) {
          const { linkSchoolSignaturesToPerson } = await import('@/lib/org-documents/subject')
          await linkSchoolSignaturesToPerson(db, candidateAppId, personId)
        }
        // Na lista de espera não ocupa vaga: primeiro "Oferecer vaga" (que confere se cabe).
        if ((candidateApp?.form_data as { ev?: { lista_espera?: unknown } } | null)?.ev?.lista_espera) {
          redirect(`/${slug}/inscricoes?flash_error=${encodeURIComponent('Esta inscrição está na lista de espera. Abra a inscrição e use "Oferecer vaga" antes de aceitar.')}`)
        }
        const cotaErro = await checkClassCategoryQuota(db, classId, (candidateApp?.form_data as Record<string, unknown> | null) ?? null)
        if (cotaErro) redirect(`/${slug}/inscricoes?flash_error=${encodeURIComponent(cotaErro)}`)
      }
      await enrollStudent({ organizationId: orgIdForm, personId, classId, acceptedBy: actingUser?.id ?? null })
      // Hospedagem de casal em que o cônjuge também participa do evento:
      // ele vira participante junto (quem só vem se hospedar, não).
      if (candidateAppId) {
        spouseEnrolledName = await enrollLodgingSpouse({ organizationId: orgIdForm, classId, applicationId: candidateAppId, acceptedBy: actingUser?.id ?? null })
      }
      // Inscrição de família do formulário de evento: aceita os familiares junto.
      let familyAppIds: string[] = []
      if (candidateAppId && formData.get('approve_group') === 'on') {
        const { approveFamilyMembers } = await import('@/lib/students/approveFamily')
        const approved = await approveFamilyMembers({ organizationId: orgIdForm, classId, responsibleApplicationId: candidateAppId, acceptedBy: actingUser?.id ?? null })
        familyApproved = approved.names
        familyAppIds = approved.applicationIds
      }
      // Evento: ingresso com QR Code para cada pessoa aceita (e e-mail com os QRs).
      if (candidateAppId && approvedClassRow?.schools?.school_type === 'evento') {
        // Pix com comprovante conferido: registra quem recebeu e o que a base passa a dever à unidade.
        const { registerManualEventReceipts } = await import('@/lib/finance/receiving')
        await registerManualEventReceipts(db, {
          orgId: orgIdForm, schoolId: approvedClassRow.school_id, eventName: approvedClassRow.schools.name,
          applicationIds: [candidateAppId, ...familyAppIds], userId: actingUser?.id ?? null,
        }).catch(err => console.error('[recebimento] inscrição aceita sem registro', candidateAppId, err))
        const { issueAndSendEventTickets } = await import('@/lib/events/tickets')
        await issueAndSendEventTickets(db, { slug, classId, applicationIds: [candidateAppId, ...familyAppIds], onlyNotEmailed: true }).catch(() => {})
      }

      const notifyCandidate = formData.get('notify_candidate') === 'on'
      const notifyLeader = formData.get('notify_leader') === 'on'
      if (notifyCandidate || notifyLeader) {
        let leaderEmail: string | null = null
        if (notifyLeader && approvedClassRow) {
          const { data: leaderRow } = await db.from('school_leaders').select('user_id').eq('school_id', approvedClassRow.school_id).maybeSingle()
          if (leaderRow?.user_id) {
            const { data: leaderUser } = await db.auth.admin.getUserById(leaderRow.user_id)
            leaderEmail = leaderUser.user?.email ?? null
          }
        }
        const { data: personRowForNotify } = await db.from('people').select('full_name').eq('id', personId).maybeSingle()
        await notifyFinancePendency({
          organizationId: orgIdForm,
          personId,
          personName: personRowForNotify?.full_name ?? 'Pessoa',
          notifyCandidate,
          notifyLeaderEmail: leaderEmail,
        })
      }
    }
    let candidateLanguage: string | null | undefined
    if (tipo === 'pre_inscricao') {
      const { data: interestForm, error } = await db.from('school_interest_forms')
        .update({ status: 'convertido', responded_at: now, reviewed_at: now, reviewed_by: actingUser?.id ?? null, class_id: classId, decision_note: decisionNote, decision_note_shared: decisionNoteShared })
        .eq('id', id)
        .select('language')
        .single()
      if (error?.code === 'PGRST204') {
        await db.from('school_interest_forms').update({ status: 'convertido', responded_at: now, class_id: classId }).eq('id', id)
      }
      candidateLanguage = interestForm?.language
    } else if (tipo === 'aluno') {
      await db.from('student_applications')
        .update({ status: 'aprovado', reviewed_at: now, reviewed_by: actingUser?.id ?? null, class_id: classId, decision_note: decisionNote, decision_note_shared: decisionNoteShared })
        .eq('id', id)
      // student_applications não guarda idioma — melhor esforço via a
      // pré-inscrição mais recente da mesma pessoa nessa escola.
      if (personId) {
        const { data: interestForm } = await db.from('school_interest_forms')
          .select('language').eq('person_id', personId).eq('school_id', approvedClassRow?.school_id ?? '')
          .order('created_at', { ascending: false }).limit(1).maybeSingle()
        candidateLanguage = interestForm?.language
      }
    }
    // Email de aprovação — best-effort, não bloqueia o redirect
    if (personId && approvedClassRow && classId) {
      const schoolInfo = approvedClassRow.schools
      if (schoolInfo?.contact_email) {
        let recipientEmail = email || null
        if (!recipientEmail) {
          const { data: contact } = await db.from('person_contacts')
            .select('value').eq('person_id', personId).eq('type', 'email')
            .order('is_primary', { ascending: false }).limit(1).maybeSingle()
          recipientEmail = (contact as { value?: string } | null)?.value ?? null
        }
        if (recipientEmail) {
          const { data: personRow } = await db.from('people').select('full_name').eq('id', personId).maybeSingle()
          const { data: orgRowForEmail } = await db.from('organizations').select('name').eq('id', orgIdForm).maybeSingle()
          const { sendApprovalEmail } = await import('@/lib/email/sendApprovalEmail')
          sendApprovalEmail({
            to: recipientEmail,
            candidateName: (personRow as { full_name?: string } | null)?.full_name ?? 'Candidato',
            organizationName: orgRowForEmail?.name ?? 'Organização',
            schoolName: schoolInfo.name,
            className: approvedClassRow.name,
            startsAt: approvedClassRow.starts_at,
            replyTo: schoolInfo.contact_email,
            organizationId: orgIdForm,
            schoolId: approvedClassRow.school_id,
            decisionNote: decisionNoteShared ? decisionNote : null,
            language: candidateLanguage,
          }).catch(() => {})
        }
      }
    }

    const { redirect: redir } = await import('next/navigation')
    redir(`/${slug}/pessoas?tab=alunos&flash_success=${encodeURIComponent(familyApproved.length
      ? `Aprovado e adicionado à turma, junto com a família: ${familyApproved.join(', ')}`
      : spouseEnrolledName
      ? `Aprovado e adicionado à turma, junto com o cônjuge ${spouseEnrolledName}`
      : 'Aluno aprovado e adicionado à turma')}`)
  }

  // O envio do formulário definitivo já leva a candidatura direto pra
  // 'em_analise' (formulario-obreiro/[token]/actions.ts) — o líder não
  // precisa mais "encaminhar ao DH" manualmente. Isso só guarda a palavra
  // opcional do líder sobre receber a pessoa, sem mexer em status.
  async function salvarPalavraLider(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const { createClient } = await import('@/lib/supabase/server')
    const db = adm()
    const authClient = await createClient()
    const id = formData.get('id') as string
    const leaderWord = (formData.get('leader_word') as string | null)?.trim() || null
    const leaderWordShared = formData.get('leader_word_shared') === 'on'
    const { data: { user } } = await authClient.auth.getUser()
    if (!id || !user) return
    await db.from('staff_applications').update({
      leader_accepted_at: new Date().toISOString(),
      leader_accepted_by: user.id,
      leader_word: leaderWord,
      leader_word_shared: leaderWordShared,
    }).eq('id', id)
  }

  async function disponibilizarFormulario(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const db = adm()
    const { headers: hdrs } = await import('next/headers')

    const interestFormId = formData.get('interest_form_id') as string
    const sendEmail = formData.get('send_email') !== '0'
    const langParam = (formData.get('lang') as string | null) || undefined

    // Busca o interest form e a escola
    const { data: form } = await db
      .from('school_interest_forms')
      .select('id, organization_id, full_name, email, phone, language, school_id, class_id, person_id, schools(id, name, contact_email)')
      .eq('id', interestFormId)
      .single()

    if (!form) return { error: 'not_found' }
    const formPersonId = (form as unknown as { person_id: string | null }).person_id

    const escola = form.schools as unknown as {
      id: string; name: string; contact_email: string | null
    } | null

    // Cria ou reutiliza school_applications
    const { data: existing } = await db
      .from('school_applications')
      .select('id, token, token_expires_at')
      .eq('interest_form_id', interestFormId)
      .in('status', ['rascunho', 'enviado'])
      .maybeSingle()

    let token: string
    let expiresAt: string

    if (existing) {
      token = existing.token
      expiresAt = existing.token_expires_at
    } else {
      // Se essa pessoa já tem dados pessoais conhecidos (foi obreira, já
      // fez outra escola, veio de um import), pré-preenche a seção 5
      // (dados pessoais) do formulário — ela só revisa/confirma em vez de
      // digitar tudo de novo. Ver src/lib/people/getPersonPrefillData.ts.
      const { getPersonPrefillData } = await import('@/lib/people/getPersonPrefillData')
      const s5Prefill = formPersonId ? await getPersonPrefillData(formPersonId) : null

      const { data: newApp } = await db
        .from('school_applications')
        .insert({
          interest_form_id: interestFormId,
          organization_id: (form as unknown as { organization_id: string }).organization_id,
          school_id: form.school_id,
          class_id: form.class_id,
          status: 'rascunho',
          form_data: {
            prefill: {
              nome: form.full_name,
              email: form.email,
              telefone: form.phone,
              idioma: (form as unknown as { language?: string }).language,
            },
            ...(s5Prefill ? { s5: s5Prefill } : {}),
          },
        })
        .select('token, token_expires_at')
        .single()
      if (!newApp) return { error: 'Não foi possível criar o formulário.' }
      token = newApp.token
      expiresAt = newApp.token_expires_at
    }

    // Monta URL
    const headersList = await hdrs()
    const host = headersList.get('host') ?? 'localhost:3000'
    const protocol = host.startsWith('localhost') ? 'http' : 'https'
    const formUrl = `${protocol}://${host}/${slug}/formulario/${token}`
    // O CTA/links dentro do e-mail precisam abrir o formulário já no mesmo
    // idioma escolhido pra enviar o e-mail — senão o texto vem num idioma
    // e o formulário abre em outro. O link retornado ao cliente (formUrl)
    // fica sem esse parâmetro pois o cliente já anexa o idioma escolhido.
    const formUrlForEmail = langParam ? `${formUrl}?lang=${langParam}` : formUrl

    // Tenta enviar e-mail somente se a escola tiver e-mail configurado e o
    // usuário tiver escolhido enviar agora (em vez de só copiar o link)
    let emailWarning: string | undefined
    if (!sendEmail) {
      // usuário escolheu "copiar link" — não é falha, não gera aviso
    } else if (escola?.contact_email) {
      const { sendFormEmail } = await import('@/lib/email/sendFormEmail')
      const { data: orgRowForEmail } = await db.from('organizations')
        .select('name').eq('id', (form as unknown as { organization_id: string }).organization_id).maybeSingle()
      const emailResult = await sendFormEmail({
        to: form.email,
        candidateName: form.full_name,
        orgName: orgRowForEmail?.name,
        schoolName: escola.name,
        formUrl: formUrlForEmail,
        expiresAt,
        replyTo: escola.contact_email,
        language: langParam ?? (form as unknown as { language?: string }).language,
        organizationId: (form as unknown as { organization_id: string }).organization_id,
        schoolId: escola.id,
      })
      if (!emailResult.success) {
        emailWarning = emailResult.error === 'quota_atingida' ? 'quota_atingida' : 'email_falhou'
      }
    } else {
      emailWarning = 'sem_email_eted'
    }

    // Atualiza status do interest form
    await db.from('school_interest_forms')
      .update({ status: 'formulario_enviado' })
      .eq('id', interestFormId)

    // Link curto (/l/<código>) pra quem for copiar/mandar por WhatsApp — o
    // e-mail automático (formUrlForEmail, acima) continua com a URL completa.
    const shortUrl = await getOrCreateShortLink({
      organizationId: (form as unknown as { organization_id: string }).organization_id,
      targetPath: `/${slug}/formulario/${token}`,
      createdBy: null,
    })

    // Sempre retorna o link — e-mail é opcional
    return { url: shortUrl, emailWarning, schoolId: escola?.id }
  }

  async function editarPreInscricao(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const { revalidatePath } = await import('next/cache')
    const db = adm()

    const id = formData.get('id') as string
    const classIdVal = (formData.get('class_id') as string | null) || null
    let schoolIdVal: string | null = null

    if (classIdVal) {
      const { data: cls } = await db.from('school_classes').select('school_id').eq('id', classIdVal).single()
      schoolIdVal = cls?.school_id ?? null
    }

    const update: Record<string, unknown> = {
      full_name: (formData.get('full_name') as string).trim(),
      email: (formData.get('email') as string)?.trim() || null,
      phone: (formData.get('phone') as string)?.trim() || null,
      message: (formData.get('message') as string)?.trim() || null,
      class_id: classIdVal,
    }
    if (schoolIdVal) update.school_id = schoolIdVal

    await db.from('school_interest_forms').update(update).eq('id', id)
    revalidatePath(`/${slug}/inscricoes`)
  }

  async function editarPreInscricaoObreiro(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const { revalidatePath } = await import('next/cache')
    const db = adm()
    const id = formData.get('id') as string
    const destination = (formData.get('destination') as string) || ''
    const [destType, destId] = destination.includes(':') ? destination.split(':') : [null, null]
    await db.from('staff_interest_forms').update({
      full_name: (formData.get('full_name') as string).trim(),
      email: (formData.get('email') as string)?.trim() || null,
      phone: (formData.get('phone') as string)?.trim() || null,
      message: (formData.get('message') as string)?.trim() || null,
      ministry_id: destType === 'ministry' ? destId : null,
      school_id: destType === 'school' ? destId : null,
    }).eq('id', id)
    revalidatePath(`/${slug}/inscricoes`)
  }

  async function marcarRecebidoExternamente(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const { revalidatePath } = await import('next/cache')
    const db = adm()

    const interestFormId = formData.get('interest_form_id') as string
    const { data: form } = await db
      .from('school_interest_forms')
      .select('id, organization_id, school_id, class_id')
      .eq('id', interestFormId)
      .single()
    if (!form) return

    // Garante school_id: tenta buscar pela org se estiver nulo
    let schoolId: string | null = form.school_id
    if (!schoolId) {
      const { data: school } = await db
        .from('schools')
        .select('id')
        .eq('organization_id', form.organization_id)
        .in('school_type', [...SCHOOL_APPLICATION_TYPES])
        .limit(1)
        .single()
      schoolId = school?.id ?? null
    }
    if (!schoolId) return

    // Verifica se já existe uma application
    const { data: existing } = await db
      .from('school_applications')
      .select('id, status')
      .eq('interest_form_id', interestFormId)
      .maybeSingle()

    if (existing) {
      // Se está em rascunho (ex: form enviado mas não preenchido), promove para em_analise
      if (['rascunho', 'enviado'].includes(existing.status)) {
        await db.from('school_applications')
          .update({ status: 'em_analise' })
          .eq('id', existing.id)
      }
    } else {
      const { error: insertError } = await db.from('school_applications').insert({
        organization_id: form.organization_id,
        school_id: schoolId,
        class_id: form.class_id,
        interest_form_id: form.id,
        status: 'em_analise',
        form_data: { source: 'externo' },
      })
      if (insertError) return
    }

    await db.from('school_interest_forms')
      .update({ status: 'em_analise' })
      .eq('id', interestFormId)

    revalidatePath(`/${slug}/inscricoes`)
  }

  async function marcarRecebidoExternamenteObreiro(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const { revalidatePath } = await import('next/cache')
    const { createClient } = await import('@/lib/supabase/server')
    const db = adm()
    const authClient = await createClient()
    const { data: { user: currentUser } } = await authClient.auth.getUser()

    const interestFormId = formData.get('interest_form_id') as string
    const { data: form } = await db
      .from('staff_interest_forms')
      .select('id, organization_id, ministry_id, school_id')
      .eq('id', interestFormId)
      .single()
    if (!form) return

    const { data: existing } = await db
      .from('staff_applications')
      .select('id, status')
      .eq('interest_form_id', interestFormId)
      .maybeSingle()

    if (existing) {
      if (['rascunho', 'enviado'].includes(existing.status)) {
        await db.from('staff_applications').update({ status: 'em_analise' }).eq('id', existing.id)
      }
    } else {
      await db.from('staff_applications').insert({
        organization_id: form.organization_id,
        ministry_id: form.ministry_id,
        school_id: form.school_id,
        interest_form_id: form.id,
        status: 'em_analise',
        form_data: { source: 'externo' },
        applied_at: new Date().toISOString(),
        reviewed_by: currentUser?.id ?? null,
      })
    }

    await db.from('staff_interest_forms')
      .update({ status: 'em_analise' })
      .eq('id', interestFormId)

    revalidatePath(`/${slug}/inscricoes`)
  }

  async function disponibilizarFormularioObreiro(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const { createClient } = await import('@/lib/supabase/server')
    const db = adm()
    const authClient = await createClient()

    const interestFormId = formData.get('interest_form_id') as string
    const sendEmail = formData.get('send_email') !== '0'
    const langParam = (formData.get('lang') as string | null) || undefined
    const { data: { user } } = await authClient.auth.getUser()

    const { data: form } = await db
      .from('staff_interest_forms')
      .select('id, organization_id, full_name, email, phone, language, ministry_id, school_id, person_id')
      .eq('id', interestFormId)
      .single()

    if (!form) return { error: 'not_found' }

    const { data: existing } = await db
      .from('staff_applications')
      .select('id, token, token_expires_at')
      .eq('interest_form_id', interestFormId)
      .in('status', ['rascunho', 'enviado'])
      .maybeSingle()

    let result: { url?: string; error?: string; emailWarning?: string }

    if (existing) {
      const { resendStaffApplicationEmail } = await import('@/lib/staff/staffApplicationInvite')
      result = await resendStaffApplicationEmail({
        slug,
        token: existing.token!,
        expiresAt: existing.token_expires_at!,
        organizationId: form.organization_id,
        ministryId: form.ministry_id,
        fullName: form.full_name,
        email: form.email,
        language: langParam ?? form.language,
        sendEmail,
      })
    } else {
      const { createAndSendStaffApplication } = await import('@/lib/staff/staffApplicationInvite')
      result = await createAndSendStaffApplication({
        slug,
        organizationId: form.organization_id,
        interestFormId,
        ministryId: form.ministry_id,
        schoolId: form.school_id,
        fullName: form.full_name,
        email: form.email,
        phone: form.phone,
        language: langParam ?? form.language,
        personId: form.person_id,
        leaderAcceptedBy: user?.id ?? null,
        sendEmail,
      })
    }

    if (!result.url) return result

    await db.from('staff_interest_forms')
      .update({ status: 'formulario_enviado' })
      .eq('id', interestFormId)

    return result
  }

  // Link de PRÉ-inscrição (formulário geral /servir) — só a gestão (DH)
  // divulga. Líder de ministério/escola não manda pré-inscrição: se ele já
  // conversou com a pessoa, manda direto o formulário definitivo.
  async function handleCopyServirLink() {
    'use server'
    const url = await getOrCreateShortLink({
      organizationId: orgId,
      targetPath: `/${slug}/servir`,
      createdBy: user?.id ?? null,
    })
    return { url }
  }
  async function enviarFormularioObreiroDireto(formData: FormData) {
    'use server'
    const { createClient } = await import('@/lib/supabase/server')
    const { sendDirectStaffInvite } = await import('@/lib/staff/staffApplicationInvite')
    const { revalidatePath } = await import('next/cache')
    const authClient = await createClient()
    const { data: { user } } = await authClient.auth.getUser()

    const destination = (formData.get('destination') as string) || ''
    const [destType, destId] = destination.includes(':') ? destination.split(':') : [null, null]

    const result = await sendDirectStaffInvite({
      slug,
      organizationId: orgId,
      ministryId: destType === 'ministry' ? destId : null,
      schoolId: destType === 'school' ? destId : null,
      fullName: (formData.get('full_name') as string).trim(),
      email: (formData.get('email') as string) || null,
      phone: (formData.get('phone') as string) || null,
      message: (formData.get('message') as string) || null,
      createdBy: user?.id ?? null,
    })

    revalidatePath(`/${slug}/inscricoes`)
    return result
  }

  // Também usada pra REencaminhar (não só pra quem ainda não tem escola) —
  // se a escola realmente mudar, limpa class_id: uma turma da escola antiga
  // não faz sentido continuar vinculada depois da troca. O formulário já
  // enviado (school_applications), se existir, não é tocado — fica com a
  // escola antiga; a UI já avisa disso antes de encaminhar.
  async function encaminharParaEscola(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const db = adm()
    const interestId = formData.get('interest_id') as string
    const schoolId = formData.get('school_id') as string
    if (!interestId || !schoolId) return
    const { data: current } = await db.from('school_interest_forms').select('school_id').eq('id', interestId).single()
    const changed = current?.school_id !== schoolId
    await db.from('school_interest_forms').update({
      school_id: schoolId,
      ...(changed ? { class_id: null } : {}),
    }).eq('id', interestId)
    const { redirect: redir } = await import('next/navigation')
    redir(`/${slug}/inscricoes?flash_success=${encodeURIComponent('Inscrição encaminhada para a escola.')}`)
  }

  // ministry_id/school_id sempre são gravados juntos (um null, outro com o
  // id) — já é seguro reusar pra REencaminhar quem já tinha um dos dois.
  async function encaminharParaMinisterio(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const db = adm()
    const interestId = formData.get('interest_id') as string
    const destination = (formData.get('destination') as string) || ''
    const [destType, destId] = destination.includes(':') ? destination.split(':') : [null, null]
    if (!interestId || !destId) return
    await db.from('staff_interest_forms').update({
      ministry_id: destType === 'ministry' ? destId : null,
      school_id: destType === 'school' ? destId : null,
    }).eq('id', interestId)
    const { redirect: redir } = await import('next/navigation')
    redir(`/${slug}/inscricoes?tab=obreiro&flash_success=${encodeURIComponent('Inscrição encaminhada.')}`)
  }

  // Mesma ideia de encaminharParaMinisterio, mas pro obreiro já convertido
  // (staff_applications) em vez da pré-inscrição (staff_interest_forms) —
  // cobre o caso "descobrimos no meio do processo que ele serve é em outro
  // ministério".
  async function reencaminharObreiro(formData: FormData) {
    'use server'
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const db = adm()
    const staffApplicationId = formData.get('staff_application_id') as string
    const destination = (formData.get('destination') as string) || ''
    const [destType, destId] = destination.includes(':') ? destination.split(':') : [null, null]
    if (!staffApplicationId || !destId) return
    await db.from('staff_applications').update({
      ministry_id: destType === 'ministry' ? destId : null,
      school_id: destType === 'school' ? destId : null,
    }).eq('id', staffApplicationId)
    const { redirect: redir } = await import('next/navigation')
    redir(`/${slug}/inscricoes?tab=obreiro&flash_success=${encodeURIComponent('Inscrição encaminhada.')}`)
  }
  // ── Queries ────────────────────────────────────────────────────────────────

  const [{ data: allSchoolsRaw }, { data: allMinistriesRaw }, { data: publicSchoolsRaw }, { data: publicMinistriesRaw }] = await Promise.all([
    sb.from('schools').select('id, name, school_type').eq('organization_id', orgId).eq('active', true).order('name'),
    sb.from('ministries').select('id, name').eq('organization_id', orgId).eq('active', true).order('name'),
    sb.from('schools').select('id, name, slug').eq('organization_id', orgId).eq('active', true).eq('is_public', true).in('school_type', [...SCHOOL_APPLICATION_TYPES]).order('name'),
    sb.from('ministries').select('id, name, slug').eq('organization_id', orgId).eq('active', true).eq('is_public', true).order('name'),
  ])
  const allSchools = (allSchoolsRaw ?? []) as Array<{ id: string; name: string; school_type: string }>
  // Destinos do "+ Aluno": mesma regra de getPreInscricaoScope (que revalida
  // no servidor) — gestão com escrita escolhe qualquer escola que recebe
  // inscrição; líder só as escolas que lidera.
  const preInscricaoSchools = allSchools
    .filter(s => (SCHOOL_APPLICATION_TYPES as readonly string[]).includes(s.school_type))
    .filter(s => canWrite || leaderSchoolIds.includes(s.id))
    .map(s => ({ id: s.id, name: s.name }))
  const allMinistries = (allMinistriesRaw ?? []) as Array<{ id: string; name: string }>

  // Filtro de contexto: quem chega de dentro de uma escola, ministério ou
  // turma (Quadro de Obreiros, Participantes, cartões do Início) vê só o que
  // é dali, com uma etiqueta para voltar a ver tudo. Só restringe — o que a
  // pessoa pode ver continua decidido acima (roleFiltered).
  // Escola vinculada a ministério (linked_ministry_id) é o mesmo time: a
  // inscrição pode ter chegado por qualquer um dos dois (igual ao Quadro de
  // Obreiros, ver getOpenStaffCandidatesForUnit).
  let scope: { classId: string | null; schoolIds: string[]; ministryIds: string[]; label: string; backHref: string } | null = null
  if (turmaFilter) {
    const { data: t } = await sb.from('school_classes').select('name, school_id, schools(name, organization_id)').eq('id', turmaFilter).maybeSingle()
    const sch = t?.schools as unknown as { name: string; organization_id: string } | null
    if (t && sch && sch.organization_id === orgId) scope = { classId: turmaFilter, schoolIds: [], ministryIds: [], label: sch.name === t.name ? t.name : `${sch.name} · ${t.name}`, backHref: `/${slug}/escolas/${t.school_id}/turmas/${turmaFilter}` }
  } else if (unidade?.startsWith('escola:')) {
    const { data: s } = await sb.from('schools').select('id, name, linked_ministry_id').eq('id', unidade.slice(7)).eq('organization_id', orgId).maybeSingle()
    if (s) scope = { classId: null, schoolIds: [s.id], ministryIds: s.linked_ministry_id ? [s.linked_ministry_id] : [], label: s.name, backHref: `/${slug}/escolas/${s.id}` }
  } else if (unidade?.startsWith('ministerio:')) {
    const mid = unidade.slice(11)
    const [{ data: m }, { data: linked }] = await Promise.all([
      sb.from('ministries').select('id, name').eq('id', mid).eq('organization_id', orgId).maybeSingle(),
      sb.from('schools').select('id').eq('linked_ministry_id', mid),
    ])
    if (m) scope = { classId: null, schoolIds: (linked ?? []).map(x => x.id), ministryIds: [m.id], label: m.name, backHref: `/${slug}/ministerios/${m.id}` }
  }
  const publicSchools = (publicSchoolsRaw ?? []).filter((s: { slug: string | null }) => s.slug) as Array<{ id: string; name: string; slug: string }>
  const publicMinistries = (publicMinistriesRaw ?? []).filter((m: { slug: string | null }) => m.slug) as Array<{ id: string; name: string; slug: string }>
  // Link público exibido só cobre o escopo de quem está vendo — mostrar o
  // botão com base na organização inteira e filtrar por dentro deixava o
  // card vazio pra quem lidera uma escola/ministério sem link público,
  // mesmo havendo outro na mesma organização.
  const visiblePublicSchools = isManagement ? publicSchools : publicSchools.filter(s => viewAlunoSchoolIds.includes(s.id))
  const visiblePublicMinistries = isManagement ? publicMinistries : publicMinistries.filter(m => leaderMinistryIds.includes(m.id))

  async function solicitarTransferenciaEscola(formData: FormData) {
    'use server'
    const { userId, role } = await assertCanRequestTransfer(orgId)
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const db = adm()
    const interestId = formData.get('interest_id') as string
    const schoolId = formData.get('school_id') as string
    const motivo = ((formData.get('motivo') as string) || '').trim()
    if (!interestId || !schoolId || !motivo) return { error: 'Preencha o destino e o motivo.' }

    const { data: interestForm } = await db.from('school_interest_forms').select('full_name').eq('id', interestId).single()
    const schoolName = allSchools.find(s => s.id === schoolId)?.name ?? 'escola selecionada'

    const { data: existing } = await db.from('service_requests')
      .select('id')
      .eq('school_interest_form_id', interestId)
      .eq('request_type', 'transferencia_aluno')
      .in('status', ['pendente', 'em_analise'])
      .maybeSingle()

    const payload = {
      organization_id: orgId,
      requester_id: userId,
      requester_role: role,
      target_department: 'dh',
      request_type: 'transferencia_aluno',
      subject: `Transferência solicitada — ${interestForm?.full_name ?? 'candidato'}`,
      description: `Motivo: ${motivo}\n\nEscola solicitada: ${schoolName}`,
      school_interest_form_id: interestId,
      status: 'pendente',
    }
    if (existing) await db.from('service_requests').update(payload).eq('id', existing.id)
    else await db.from('service_requests').insert(payload)

    const { revalidatePath: reval } = await import('next/cache')
    reval(`/${slug}/inscricoes`)
    return { success: true }
  }

  async function solicitarTransferenciaObreiro(formData: FormData) {
    'use server'
    const { userId, role } = await assertCanRequestTransfer(orgId)
    const { createAdminClient: adm } = await import('@/lib/supabase/admin')
    const db = adm()
    const interestId = (formData.get('interest_id') as string) || null
    const staffApplicationId = (formData.get('staff_application_id') as string) || null
    const destination = (formData.get('destination') as string) || ''
    const motivo = ((formData.get('motivo') as string) || '').trim()
    const [destType, destId] = destination.includes(':') ? destination.split(':') : [null, null]
    if ((!interestId && !staffApplicationId) || !destId || !motivo) return { error: 'Preencha o destino e o motivo.' }

    const destName = destType === 'ministry'
      ? allMinistries.find(m => m.id === destId)?.name
      : allSchools.find(s => s.id === destId)?.name
    const destLabel = destType === 'ministry' ? 'Ministério' : 'Escola'

    let nome = 'candidato'
    if (interestId) {
      const { data } = await db.from('staff_interest_forms').select('full_name').eq('id', interestId).single()
      nome = data?.full_name ?? nome
    } else if (staffApplicationId) {
      const { data } = await db.from('staff_applications').select('people(full_name)').eq('id', staffApplicationId).single()
      nome = (data?.people as unknown as { full_name?: string } | null)?.full_name ?? nome
    }

    const { data: existing } = await db.from('service_requests')
      .select('id')
      .eq('request_type', 'transferencia_obreiro')
      .in('status', ['pendente', 'em_analise'])
      .match(interestId ? { staff_interest_form_id: interestId } : { staff_application_id: staffApplicationId as string })
      .maybeSingle()

    const payload = {
      organization_id: orgId,
      requester_id: userId,
      requester_role: role,
      target_department: 'dh',
      request_type: 'transferencia_obreiro',
      subject: `Transferência solicitada — ${nome}`,
      description: `Motivo: ${motivo}\n\n${destLabel} solicitado(a): ${destName ?? 'destino selecionado'}`,
      staff_interest_form_id: interestId,
      staff_application_id: staffApplicationId,
      status: 'pendente',
    }
    if (existing) await db.from('service_requests').update(payload).eq('id', existing.id)
    else await db.from('service_requests').insert(payload)

    const { revalidatePath: reval } = await import('next/cache')
    reval(`/${slug}/inscricoes`)
    return { success: true }
  }

  const items: InscricaoItem[] = []
  const historico: HistoricoItem[] = []
  const assumedLookups: { item: InscricaoItem; userId: string }[] = []
  const createdByLookups: { item: InscricaoItem; userId: string }[] = []

  // As 3 consultas abaixo (pré-inscrição de aluno, candidatos a aluno,
  // pré-inscrição de obreiro) são independentes entre si — disparar juntas
  // evita 3 idas e voltas sequenciais ao banco toda vez que essa página
  // renderiza (o que acontece a cada ação do admin, já que as server actions
  // redirecionam de volta pra cá).
  const [schoolInterestRes, studentAppsRes, staffInterestRes] = await Promise.all([
    sb
      .from('school_interest_forms')
      .select('id, class_id, full_name, email, phone, message, status, created_at, responded_at, refusal_reason, reviewed_by, schools(id, name, school_type), school_classes(name), school_applications(id, status, form_data, group_id, group_role)')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false }),
    sb
      .from('student_applications')
      .select('id, class_id, status, applied_at, reviewed_at, reviewed_by, notes, refusal_reason, people(id, full_name), schools(id, name, school_type), school_classes(name)')
      .eq('organization_id', orgId)
      .order('applied_at', { ascending: false }),
    sb
      .from('staff_interest_forms')
      .select('id, full_name, email, phone, message, status, created_at, responded_at, refusal_reason, reviewed_by, ministry_id, school_id, person_id, assumed_by, assumed_at, created_by, student_staff_request_id, invite_link_id, ministries(name), schools(name), staff_applications(id, status, form_data, token)')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false }),
  ])

  // Pré-inscrições ativas (sempre carrega tudo — filtro de tipo/etapa é feito no cliente, instantâneo)
  {
    type IFRaw = {
      id: string; full_name: string; email: string; phone: string | null
      message: string | null; status: string; created_at: string; responded_at: string | null; refusal_reason: string | null; reviewed_by: string | null
      class_id: string | null
      schools: { id: string; name: string; school_type: string | null } | null; school_classes: { name: string } | null
      school_applications: { id: string; status: string; form_data: Record<string, unknown> | null; group_id: string | null; group_role: string | null }[] | null
    }
    const result = schoolInterestRes

    let rows: unknown[] = result.data ?? []

    if (result.error) {
      const fallback = await sb
        .from('school_interest_forms')
        .select('id, class_id, full_name, email, phone, message, status, created_at, responded_at, refusal_reason, schools(id, name, school_type), school_classes(name)')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false })
      rows = fallback.data ?? []
    }

    // Famílias do formulário de evento: cada pessoa é uma linha, ligadas pelo
    // group_id (= id da inscrição do responsável). Recusados/excluídos saem
    // da conta.
    const familyMembersByGroup = new Map<string, { role: string; nome: string }[]>()
    for (const r of (rows as IFRaw[])) {
      if (isFinalizado(r.status) && r.refusal_reason) continue
      for (const a of r.school_applications ?? []) {
        if (!a.group_id || !['enviado', 'em_analise', 'aprovado'].includes(a.status)) continue
        const list = familyMembersByGroup.get(a.group_id) ?? []
        list.push({ role: a.group_role ?? 'dependente', nome: r.full_name })
        familyMembersByGroup.set(a.group_id, list)
      }
    }
    function familyInfo(appRow: { group_id: string | null; group_role: string | null } | undefined, nome: string): FamilyGroupInfo | null {
      if (!appRow?.group_id) return null
      const members = familyMembersByGroup.get(appRow.group_id) ?? []
      const responsavel = members.find(m => m.role === 'responsavel')
      return {
        role: (appRow.group_role ?? 'dependente') as FamilyGroupInfo['role'],
        responsavelNome: responsavel?.nome ?? nome,
        size: members.length,
        otherNames: members.filter(m => m.nome !== nome).map(m => m.nome),
      }
    }

    for (const r of (rows as IFRaw[])) {
      const escola = r.schools as { id: string; name: string; school_type: string | null } | null
      const appRow = (r.school_applications ?? []).find(a => ['enviado', 'em_analise', 'aprovado'].includes(a.status))

      if (isFinalizado(r.status) && r.refusal_reason) {
        historico.push({
          id: r.id, tipo: 'Pré-inscrição', nome: r.full_name,
          escola: escola?.name ?? null,
          schoolId: escola?.id ?? null,
          ministryId: null,
          motivo: r.refusal_reason,
          recusadoPor: null,
          recusadoPorId: r.reviewed_by ?? null,
          status: r.status,
          criadoEm: r.created_at,
          recusadoEm: r.responded_at ?? r.created_at,
        })
      } else {
        items.push({
          id: r.id, tipo: 'pre_inscricao', tipoLabel: 'Pré-inscrição',
          tipoColor: 'bg-indigo-50 text-indigo-700',
          nome: r.full_name, email: r.email, phone: r.phone ?? null,
          escola: escola?.name ?? null, schoolId: escola?.id ?? null, schoolType: escola?.school_type ?? null,
          turma: (r.school_classes as { name: string } | null)?.name ?? null,
          classId: r.class_id ?? null,
          mensagem: r.message, status: r.status, notes: null,
          criadoEm: r.created_at, diasAberto: daysAgo(r.created_at),
          diasNaEtapaAtual: daysAgo(r.responded_at ?? r.created_at),
          personId: null,
          applicationId: appRow?.id ?? null,
          hasFormData: appRow ? (appRow.form_data !== null && Object.keys(appRow.form_data as object).length > 0) : false,
          candidateArrivalDate: (appRow?.form_data as Record<string, Record<string, string>> | undefined)?.s4?.data_chegada || null,
          candidateDepartureDate: (appRow?.form_data as Record<string, Record<string, string>> | undefined)?.s4?.data_saida || null,
          lodgingSpouseName: !appRow?.group_id && (appRow?.form_data as Record<string, Record<string, string>> | undefined)?.s4?.categoria_hospedagem === 'casal'
            ? ((appRow?.form_data as Record<string, Record<string, string>>).s5?.conjuge_nome?.trim() || 'cônjuge')
            : null,
          familyGroup: familyInfo(appRow, r.full_name),
          waitlist: !!(appRow?.form_data as { ev?: { lista_espera?: unknown } } | null)?.ev?.lista_espera,
        })
      }
    }
  }

  // Candidatos a Aluno
  {
    type SAraw = {
      id: string; class_id: string | null; status: string; applied_at: string; reviewed_at: string | null; reviewed_by: string | null; notes: string | null; refusal_reason: string | null
      people: { id: string; full_name: string } | null
      schools: { id: string; name: string; school_type: string | null } | null; school_classes: { name: string } | null
    }
    const { data } = studentAppsRes

    const studentPersonIds = [...new Set(
      ((data ?? []) as unknown as SAraw[])
        .map(r => (r.people as { id: string } | null)?.id)
        .filter((pid): pid is string => Boolean(pid))
    )]
    const studentFinanceMap = await getPeopleFinanceSummaries(orgId, studentPersonIds)

    for (const r of ((data ?? []) as unknown as SAraw[])) {
      const pessoa = r.people as { id: string; full_name: string } | null
      const escola = r.schools as { id: string; name: string; school_type: string | null } | null
      if (isFinalizado(r.status) && r.refusal_reason) {
        historico.push({
          id: r.id, tipo: `Candidato a ${participantNoun(escola?.school_type)}`, nome: pessoa?.full_name ?? '—',
          escola: escola?.name ?? null,
          schoolId: escola?.id ?? null,
          ministryId: null,
          motivo: r.refusal_reason,
          recusadoPor: null,
          recusadoPorId: r.reviewed_by ?? null,
          status: r.status,
          criadoEm: r.applied_at,
          recusadoEm: r.reviewed_at ?? r.applied_at,
        })
      } else {
        items.push({
          id: r.id, tipo: 'aluno', tipoLabel: `Candidato a ${participantNoun(escola?.school_type)}`,
          tipoColor: 'bg-sky-50 text-sky-700',
          nome: pessoa?.full_name ?? '—', email: null, phone: null,
          escola: escola?.name ?? null, schoolId: escola?.id ?? null, schoolType: escola?.school_type ?? null,
          turma: (r.school_classes as { name: string } | null)?.name ?? null,
          classId: r.class_id ?? null,
          mensagem: null, status: r.status, notes: r.notes ?? null,
          criadoEm: r.applied_at, diasAberto: daysAgo(r.applied_at),
          diasNaEtapaAtual: daysAgo(r.reviewed_at ?? r.applied_at),
          personId: pessoa?.id ?? null,
          financeSummary: pessoa?.id ? studentFinanceMap.get(pessoa.id) ?? null : null,
        })
      }
    }
  }

  // Pré-inscrições de Obreiro + Candidatos a Obreiro
  {
    // Pré-inscrições de obreiro (staff_interest_forms)
    type SIFRaw = {
      id: string; full_name: string; email: string; phone: string | null
      message: string | null; status: string; created_at: string; responded_at: string | null
      refusal_reason: string | null; reviewed_by: string | null
      ministry_id: string | null; school_id: string | null; person_id: string | null
      assumed_by: string | null; assumed_at: string | null
      created_by: string | null
      student_staff_request_id: string | null
      invite_link_id: string | null
      ministries: { name: string } | null
      schools: { name: string } | null
      staff_applications: { id: string; status: string; form_data: Record<string, unknown> | null; token: string | null }[] | null
    }
    const sifResult = staffInterestRes
    // Pedidos de aluno da ETED que viraram estas pré-inscrições (com o parecer).
    const studentRequests = await getStaffRequestsByIds(
      ((sifResult.data ?? []) as unknown as SIFRaw[]).map(r => r.student_staff_request_id).filter((v): v is string => !!v),
    )
    const studentRequestInfo = (id: string | null): StudentRequestInfo | null => {
      const r = id ? studentRequests.get(id) : null
      if (!r || !r.leader_opinion) return null
      return {
        opinion: r.leader_opinion, opinionLabel: OPINION_LABELS[r.leader_opinion], comment: r.leader_comment,
        leaderName: r.leaderName, schoolName: r.schoolName, className: r.className, leaderAt: r.leader_at,
      }
    }

    for (const r of ((sifResult.data ?? []) as unknown as SIFRaw[])) {
      const ministry = r.ministries as { name: string } | null
      const school = r.schools as { name: string } | null
      const appRow = (r.staff_applications ?? []).find(a => ['enviado', 'em_analise', 'aprovado'].includes(a.status))
        ?? (r.staff_applications ?? []).find(a => a.status === 'rascunho')

      // Uma vez que a candidatura (staff_applications) já foi enviada, o card
      // 'obreiro' (montado abaixo, a partir de staff_applications) já representa
      // esse candidato — evita duplicar o mesmo nome em dois cards na lista.
      const appJaEnviada = !!appRow && ['enviado', 'em_analise', 'aprovado'].includes(appRow.status)

      if (isFinalizado(r.status) && r.refusal_reason) {
        historico.push({
          id: r.id, tipo: 'Pré-inscrição Obreiro', nome: r.full_name,
          escola: ministry?.name ?? school?.name ?? null,
          schoolId: r.school_id ?? null,
          ministryId: r.ministry_id ?? null,
          motivo: r.refusal_reason,
          recusadoPor: null,
          recusadoPorId: r.reviewed_by ?? null,
          status: r.status,
          criadoEm: r.created_at,
          recusadoEm: r.responded_at ?? r.created_at,
        })
      } else if (!appJaEnviada) {
        const item: InscricaoItem = {
          id: r.id, tipo: 'pre_inscricao_obreiro',
          ...(isReadmission(appRow?.form_data)
            ? { tipoLabel: 'Readmissão de obreiro', tipoColor: 'bg-sky-50 text-sky-700' }
            : r.student_staff_request_id
            ? { tipoLabel: 'Aluno da ETED → obreiro', tipoColor: 'bg-violet-50 text-violet-700' }
            : { tipoLabel: 'Pré-inscrição Obreiro', tipoColor: 'bg-orange-50 text-orange-700' }),
          studentRequest: studentRequestInfo(r.student_staff_request_id),
          nome: r.full_name, email: r.email, phone: r.phone ?? null,
          escola: ministry?.name ?? school?.name ?? null, schoolId: r.school_id, turma: null, classId: null,
          mensagem: r.message, status: r.status, notes: null,
          criadoEm: r.created_at, diasAberto: daysAgo(r.created_at),
          diasNaEtapaAtual: daysAgo(r.assumed_at ?? r.responded_at ?? r.created_at),
          personId: r.person_id ?? null,
          ministryId: r.ministry_id,
          staffApplicationId: appRow?.id ?? null,
          hasFormData: appRow ? (appRow.form_data !== null && Object.keys(appRow.form_data as object).length > 1) : false,
          viaInviteLink: !!r.invite_link_id,
        }
        items.push(item)
        if (r.assumed_by) assumedLookups.push({ item, userId: r.assumed_by })
        // Do pedido do aluno o created_by é o líder que deu o parecer — não é "convite direto".
        if (r.created_by && !r.student_staff_request_id) createdByLookups.push({ item, userId: r.created_by })
      }
    }

    // Candidatos a Obreiro (staff_applications sem interest_form ou com formulário preenchido)
    type StaffRaw = {
      id: string; ministry_id: string | null; school_id: string | null; interest_form_id: string | null; status: string; applied_at: string; reviewed_at: string | null; reviewed_by: string | null; refusal_reason: string | null; notes: string | null; form_data: Record<string, unknown> | null
      pastor_reference_skip_reason: string | null; amigo_reference_skip_reason: string | null; hospedagem_skip_reason: string | null; leader_accepted_at: string | null
      people: { id: string; full_name: string } | null
      ministries: { name: string } | null
      schools: { name: string } | null
    }
    const result = await sb
      .from('staff_applications')
      .select('id, ministry_id, school_id, interest_form_id, status, applied_at, reviewed_at, reviewed_by, refusal_reason, notes, form_data, pastor_reference_skip_reason, amigo_reference_skip_reason, hospedagem_skip_reason, leader_accepted_at, people(id, full_name), ministries(name), schools(name)')
      .eq('organization_id', orgId)
      .order('applied_at', { ascending: false })

    let rows: unknown[] = result.data ?? []

    if (result.error) {
      const fallback = await sb
        .from('staff_applications')
        .select('id, ministry_id, interest_form_id, status, applied_at, reviewed_at, reviewed_by, notes, form_data, people(id, full_name), ministries(name)')
        .eq('organization_id', orgId)
        .order('applied_at', { ascending: false })
      rows = fallback.data ?? []
    }

    const staffPersonIds = (rows as StaffRaw[])
      .map(row => row.people?.id)
      .filter((id): id is string => Boolean(id))
    const staffEmailsByPerson = new Map<string, string>()
    const staffLoginByPerson = new Set<string>()
    const staffFinanceMap = await getPeopleFinanceSummaries(orgId, staffPersonIds)

    if (staffPersonIds.length > 0) {
      const [{ data: contacts }, { data: profiles }] = await Promise.all([
        sb.from('person_contacts')
          .select('person_id, value')
          .in('person_id', staffPersonIds)
          .eq('type', 'email')
          .order('is_primary', { ascending: false }),
        sb.from('staff_profiles')
          .select('person_id, user_id')
          .in('person_id', staffPersonIds),
      ])

      for (const contact of (contacts ?? []) as Array<{ person_id: string; value: string }>) {
        if (!staffEmailsByPerson.has(contact.person_id)) staffEmailsByPerson.set(contact.person_id, contact.value)
      }
      for (const profile of (profiles ?? []) as Array<{ person_id: string; user_id: string | null }>) {
        if (profile.user_id) staffLoginByPerson.add(profile.person_id)
      }
    }

    // Só adiciona staff_applications que NÃO vieram de um interest_form (evita duplicata)
    // OU que já estão com status enviado/em_analise (o candidato já preencheu)
    for (const r of (rows as StaffRaw[])) {
      const pessoa = r.people as { id: string; full_name: string } | null
      const ministry = r.ministries as { name: string } | null
      const school = r.schools as { name: string } | null

      // Rascunho nunca é candidatura aqui: se veio de interest_form, já aparece
      // como pré-inscrição acima; se não veio, é o cadastro de quem JÁ é
      // obreiro (import de pessoas cria um rascunho pra pessoa completar os
      // dados — ver lib/import-pessoas) e não tem nada a ver com processo
      // seletivo. Eram 154 desses aparecendo como "Candidatura".
      if (r.status === 'rascunho') continue

      if (isFinalizado(r.status) && r.refusal_reason) {
        historico.push({
          id: r.id, tipo: 'Candidato a Obreiro', nome: pessoa?.full_name ?? '—',
          escola: ministry?.name ?? school?.name ?? null,
          schoolId: r.school_id ?? null,
          ministryId: r.ministry_id ?? null,
          motivo: r.refusal_reason,
          recusadoPor: null,
          recusadoPorId: r.reviewed_by ?? null,
          status: r.status,
          criadoEm: r.applied_at,
          recusadoEm: r.reviewed_at ?? r.applied_at,
        })
      } else {
        items.push({
          id: r.id, tipo: 'obreiro',
          // Readmissão: já foi obreiro aqui; o líder precisa validar o retorno.
          ...(isReadmission(r.form_data)
            ? { tipoLabel: r.leader_accepted_at ? 'Readmissão de obreiro' : 'Readmissão · falta validação da liderança', tipoColor: 'bg-sky-50 text-sky-700' }
            : { tipoLabel: 'Candidato a Obreiro', tipoColor: 'bg-amber-50 text-amber-700' }),
          nome: pessoa?.full_name ?? '—', email: pessoa?.id ? staffEmailsByPerson.get(pessoa.id) ?? null : null, phone: null,
          escola: ministry?.name ?? school?.name ?? null, schoolId: r.school_id ?? null, turma: null, classId: null, mensagem: null,
          status: r.status, notes: r.notes ?? null,
          criadoEm: r.applied_at, diasAberto: daysAgo(r.applied_at),
          diasNaEtapaAtual: daysAgo(r.reviewed_at ?? r.applied_at),
          personId: pessoa?.id ?? null,
          ministryId: r.ministry_id,
          hasLogin: pessoa?.id ? staffLoginByPerson.has(pessoa.id) : false,
          staffApplicationId: r.id,
          hasFormData: r.form_data !== null && Object.keys(r.form_data as object).length > 1,
          pastorSkipped: !!r.pastor_reference_skip_reason,
          amigoSkipped: !!r.amigo_reference_skip_reason,
          hospedagemSkipped: !!r.hospedagem_skip_reason,
          candidateArrivalDate: (r.form_data as Record<string, Record<string, string>> | null)?.s6?.data_chegada || null,
          financeSummary: pessoa?.id ? staffFinanceMap.get(pessoa.id) ?? null : null,
        })
      }
    }

    const obreiroAppIds = items
      .filter(i => i.tipo === 'obreiro' && i.staffApplicationId)
      .map(i => i.staffApplicationId as string)

    if (obreiroAppIds.length > 0) {
      // Antecedentes, avanços manuais e hospedagem: as três juntas.
      const [{ data: checks }, { data: advances }, { data: hospRequests }] = await Promise.all([
        sb.from('background_checks')
          .select('id, staff_application_id, check_type, country, status, issued_at, expires_at, notes, flagged_concern, document_path, document_name, document_mime, document_size, document_code')
          .in('staff_application_id', obreiroAppIds),
        sb.from('pipeline_stage_advances')
          .select('application_id, to_stage').eq('application_type', 'obreiro').in('application_id', obreiroAppIds),
        sb.from('service_requests')
          .select('staff_application_id, status, requested_arrival_date, requested_departure_date, created_at')
          .eq('request_type', 'hospedagem_obreiro')
          .in('staff_application_id', obreiroAppIds)
          .order('created_at', { ascending: false }),
      ])

      type CheckRow = { id: string; staff_application_id: string; check_type: string; country: string | null; status: string; issued_at: string | null; expires_at: string | null; notes: string | null; flagged_concern: boolean; document_path: string | null; document_name: string | null; document_mime: string | null; document_size: number | null; document_code: string | null }
      // Atestado da PF anexado antes da leitura automática: lê o número agora (uma vez).
      await fillMissingPfCodes(sb, (checks ?? []) as CheckRow[])
      const summaries = new Map<string, BgCheckSummary>()
      const rowsByApp = new Map<string, CheckRow[]>()
      for (const c of (checks ?? []) as CheckRow[]) {
        const s = summaries.get(c.staff_application_id) ?? { total: 0, pendentes: 0, reprovados: 0, flagged: 0, expirados: 0 }
        s.total += 1
        if (isCheckOpen(c)) s.pendentes += 1
        if (c.status === 'reprovado') s.reprovados += 1
        if (c.flagged_concern) s.flagged += 1
        if (c.expires_at && new Date(c.expires_at) < new Date()) s.expirados += 1
        summaries.set(c.staff_application_id, s)
        rowsByApp.set(c.staff_application_id, [...(rowsByApp.get(c.staff_application_id) ?? []), c])
      }

      for (const item of items) {
        if (item.tipo === 'obreiro' && item.staffApplicationId) {
          item.bgCheckSummary = summaries.get(item.staffApplicationId) ?? null
          item.backgroundChecks = rowsByApp.get(item.staffApplicationId) ?? []
        }
      }

      // Avanço manual de etapa (tela da candidatura) — sem isso o card ficava
      // parado numa etapa que a candidatura já mostra como concluída.
      const advancedByApp = new Map<string, string[]>()
      for (const a of (advances ?? []) as Array<{ application_id: string; to_stage: string }>) {
        advancedByApp.set(a.application_id, [...(advancedByApp.get(a.application_id) ?? []), a.to_stage])
      }
      for (const item of items) {
        if (item.tipo === 'obreiro' && item.staffApplicationId) item.advancedStages = advancedByApp.get(item.staffApplicationId)
      }

      const hospByApp = new Map<string, { status: string; arrivalDate: string | null; departureDate: string | null }>()
      for (const h of (hospRequests ?? []) as Array<{ staff_application_id: string; status: string; requested_arrival_date: string | null; requested_departure_date: string | null }>) {
        if (!hospByApp.has(h.staff_application_id)) hospByApp.set(h.staff_application_id, { status: h.status, arrivalDate: h.requested_arrival_date, departureDate: h.requested_departure_date })
      }
      for (const item of items) {
        if (item.tipo === 'obreiro' && item.staffApplicationId) {
          const hosp = hospByApp.get(item.staffApplicationId) ?? null
          item.hospedagemStatus = hosp?.status ?? null
          item.hospedagemArrivalDate = hosp?.arrivalDate ?? null
          item.hospedagemDepartureDate = hosp?.departureDate ?? null
          item.hospedagemResolved = hosp?.status === 'resolvido'
        }
      }
    }
  }

  // Hospedagem do aluno — mesmo padrão do obreiro, ligado por school_application_id.
  {
    const alunoAppIds = items
      .filter(i => i.tipo === 'pre_inscricao' && i.applicationId)
      .map(i => i.applicationId as string)

    if (alunoAppIds.length > 0) {
      const { data: hospRequestsAluno } = await sb
        .from('service_requests')
        .select('school_application_id, status, requested_arrival_date, requested_departure_date, created_at')
        .eq('request_type', 'hospedagem_aluno')
        .in('school_application_id', alunoAppIds)
        .order('created_at', { ascending: false })

      const hospByAppAluno = new Map<string, { status: string; arrivalDate: string | null; departureDate: string | null }>()
      for (const h of (hospRequestsAluno ?? []) as Array<{ school_application_id: string; status: string; requested_arrival_date: string | null; requested_departure_date: string | null }>) {
        if (!hospByAppAluno.has(h.school_application_id)) hospByAppAluno.set(h.school_application_id, { status: h.status, arrivalDate: h.requested_arrival_date, departureDate: h.requested_departure_date })
      }
      for (const item of items) {
        if (item.tipo === 'pre_inscricao' && item.applicationId) {
          const hosp = hospByAppAluno.get(item.applicationId) ?? null
          item.hospedagemStatus = hosp?.status ?? null
          item.hospedagemArrivalDate = hosp?.arrivalDate ?? null
          item.hospedagemDepartureDate = hosp?.departureDate ?? null
          item.hospedagemResolved = hosp?.status === 'resolvido'
        }
      }
    }
  }

  // Status/respostas de referências (pastor/amigo) — evita que "Links de
  // recomendação" ofereça gerar link de novo quando já foi respondido.
  {
    const staffRefIds = items
      .filter(i => (i.tipo === 'pre_inscricao_obreiro' || i.tipo === 'obreiro') && i.staffApplicationId)
      .map(i => i.staffApplicationId as string)
    const schoolRefIds = items
      .filter(i => i.tipo === 'pre_inscricao' && i.applicationId)
      .map(i => i.applicationId as string)

    type RefRow = { staff_application_id: string | null; school_application_id: string | null; type: string; status: string; form_data: Record<string, string> | null; reviewed_at: string | null }
    const refByApp = new Map<string, RefSummary>()

    const [staffRefs, schoolRefs] = await Promise.all([
      staffRefIds.length > 0
        ? sb.from('reference_forms').select('staff_application_id, school_application_id, type, status, form_data, reviewed_at')
          .in('staff_application_id', staffRefIds).in('type', ['pastor', 'amigo'])
        : Promise.resolve({ data: [] as RefRow[] }),
      schoolRefIds.length > 0
        ? sb.from('reference_forms').select('staff_application_id, school_application_id, type, status, form_data, reviewed_at')
          .in('school_application_id', schoolRefIds).in('type', ['pastor', 'amigo'])
        : Promise.resolve({ data: [] as RefRow[] }),
    ])

    for (const r of [...(staffRefs.data ?? []), ...(schoolRefs.data ?? [])] as RefRow[]) {
      const appId = r.staff_application_id ?? r.school_application_id
      if (!appId || (r.type !== 'pastor' && r.type !== 'amigo')) continue
      const entry = refByApp.get(appId) ?? { pastor: null, amigo: null }
      entry[r.type as 'pastor' | 'amigo'] = { status: r.status, data: r.form_data, reviewed: !!r.reviewed_at }
      refByApp.set(appId, entry)
    }

    for (const item of items) {
      const appId = item.tipo === 'pre_inscricao' ? item.applicationId : item.staffApplicationId
      if (appId && refByApp.has(appId)) item.refSummary = refByApp.get(appId)
    }
  }

  const roleFiltered = items.filter(i => inScope(i.tipo, i.schoolId, i.ministryId))

  // De quem é a vez: obreiro pela regra da aprovação; aluno, só a hospitalidade.
  const turns = new Map((await turnsPromise).map(t => [t.id, t] as const))
  for (const item of roleFiltered) {
    if (isFinalizado(item.status)) continue
    if (item.tipo === 'obreiro') {
      const turn = turns.get(item.id)
      if (turn) item.turn = isManagement ? { dh: turn.dh, hospitalidade: turn.hospitalidade, outros: turn.outros } : turnForLeaders(turn)
    } else if (item.tipo === 'pre_inscricao' && ['pendente', 'em_analise'].includes(item.hospedagemStatus ?? '')) {
      item.turn = { dh: [], hospitalidade: true, outros: [] }
    } else if (isManagement && item.tipo === 'pre_inscricao_obreiro' && item.status === 'pendente'
      && !item.ministryId && !item.schoolId) {
      // Sem ministério nem escola, nenhum líder vê: só o DH pode procurar a pessoa.
      item.turn = { dh: [{ text: 'Fazer o primeiro contato', href: `/${slug}/inscricoes?tab=obreiro&highlight=${item.id}` }], hospitalidade: false, outros: [] }
    }
  }
  // O DH abre direto no que precisa dele, a não ser que o link já peça outra coisa.
  const plainLink = tab === 'todas' && etapa === 'todas' && !q && !unidade && !turmaFilter && !highlight
  const initialVez = vez === 'dh' || vez === 'hospitalidade' || vez === 'outros' ? vez
    : !vez && userRole === 'dh' && plainLink && roleFiltered.some(i => i.turn?.dh.length) ? 'dh' : 'todas'

  roleFiltered.sort((a, b) => new Date(b.criadoEm).getTime() - new Date(a.criadoEm).getTime())
  const quota = await getEmailQuota()

  // Mesma regra de escopo do roleFiltered acima, aplicada ao histórico de
  // recusas/exclusões — sem isso, líder de ETED/escola/seminário via o
  // histórico de TODAS as escolas/ministérios da organização.
  const HISTORICO_TIPO: Record<string, string> = {
    'Pré-inscrição': 'pre_inscricao',
    'Candidato a Aluno': 'aluno',
    'Pré-inscrição Obreiro': 'pre_inscricao_obreiro',
    'Candidato a Obreiro': 'obreiro',
  }
  const historicoRoleFiltered = historico.filter(h => inScope(HISTORICO_TIPO[h.tipo] ?? h.tipo, h.schoolId, h.ministryId))

  // As 3 listas de ids abaixo (reviewer/assumed/createdBy) costumavam ser
  // resolvidas em 3 chamadas Promise.all sequenciais — cada uma batendo na
  // API de admin do Supabase Auth (uma requisição por usuário). Como toda
  // ação nessa página recarrega o Server Component inteiro, isso multiplicava
  // o tempo de resposta a cada clique. Uma única leva, deduplicada, resolve
  // todos os nomes de uma vez.
  const reviewerIds = [...new Set(historicoRoleFiltered.map(item => item.recusadoPorId).filter((id): id is string => Boolean(id)))]
  const assumedIds = [...new Set(assumedLookups.map(a => a.userId))]
  const createdByIds = [...new Set(createdByLookups.map(a => a.userId))]
  const allUserIds = [...new Set([...reviewerIds, ...assumedIds, ...createdByIds])]
  const userDisplayNames = new Map<string, string>()

  await Promise.all(allUserIds.map(async (id) => {
    const { data } = await sb.auth.admin.getUserById(id)
    const displayName = getUserDisplayName(data.user)
    if (displayName) userDisplayNames.set(id, displayName)
  }))

  for (const item of historicoRoleFiltered) {
    item.recusadoPor = item.recusadoPorId ? userDisplayNames.get(item.recusadoPorId) ?? null : null
  }
  for (const { item, userId } of assumedLookups) {
    item.assumedByName = userDisplayNames.get(userId) ?? null
  }
  for (const { item, userId } of createdByLookups) {
    item.createdByName = userDisplayNames.get(userId) ?? null
  }

  // Histórico: max 30, mais recentes primeiro
  const historicoTab = historicoRoleFiltered
    .sort((a, b) => new Date(b.recusadoEm).getTime() - new Date(a.recusadoEm).getTime())
    .slice(0, 30)

  // Unidades do convite de obreiro (seletor da janela e links já existentes).
  const inviteMinistries = fixedMinistryId ? [] : isManagement ? allMinistries : allMinistries.filter(m => leaderMinistryIds.includes(m.id))
  const inviteSchools = fixedMinistryId ? [] : isManagement ? allSchools : allSchools.filter(sc => leaderSchoolIds.includes(sc.id))

  return (
    <>
      <Header
        title="Inscrições"
        actions={
          <div className="flex items-center gap-2">
            {(canWrite || canWriteEted) && (
              <NovaPreInscricaoButton
                slug={slug}
                criarAction={criarPreInscricaoManual.bind(null, orgId, slug)}
                schools={preInscricaoSchools}
                openClasses={openClasses.map(c => ({
                  id: c.id,
                  school_id: c.school_id,
                  name: c.name,
                  starts_at: c.starts_at,
                  schoolName: c.schools?.name ?? null,
                }))}
              />
            )}
            {/* "+ Obreiro" (pré-inscrição manual) é só da gestão/DH: líder não
                usa pré-inscrição — convida com o formulário definitivo. */}
            {isManagement && canWriteObreiro && (
              <NovaPreInscricaoObreiroButton
                slug={slug}
                criarAction={criarPreInscricaoObreiroManual.bind(null, orgId, slug)}
                ministries={allMinistries}
                schools={allSchools}
              />
            )}
          </div>
        }
      />

      <Suspense><ScrollHighlight /></Suspense>
      <main className="p-4 md:p-6 space-y-4">

        {lodgingList}

        <Suspense>
        <InscricoesList
          items={roleFiltered}
          historico={historicoTab}
          slug={slug}
          orgId={orgId}
          initialTab={tab}
          initialEtapa={etapa}
          initialVez={initialVez}
          showTurnFilter={isManagement}
          hideAlunoTipo={onlyMinistryScope}
          amigoRequired={(org as { staff_friend_reference_required?: boolean }).staff_friend_reference_required !== false}
          linksAluno={visiblePublicSchools.length > 0 ? (
            <InscricaoLinkCard
              orgSlug={slug}
              schools={visiblePublicSchools.map(s => ({ slug: s.slug, name: s.name }))}
            />
          ) : null}
          // Links públicos de PRÉ-inscrição (geral e por ministério) são da
          // gestão: líder não usa pré-inscrição — convida pelo card acima, com
          // o link fixo da unidade (regra de 2026-12-18).
          linksObreiro={isManagement ? (
            <>
              <ServirLinkCard slug={slug} />
              {visiblePublicMinistries.length > 0 && (
                <MinistryLinkCard
                  orgSlug={slug}
                  ministries={visiblePublicMinistries.map(m => ({ slug: m.slug, name: m.name }))}
                />
              )}
            </>
          ) : null}
          inviteObreiro={canWriteObreiro ? (
            <StaffInviteCard unitLabel={fixedMinistryId ? allMinistries.find(m => m.id === fixedMinistryId)?.name : undefined}>
              <EnviarFormularioObreiroDiretoButton
                buttonLabel="Convidar"
                alwaysShowLabel
                buttonClassName="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-700 whitespace-nowrap"
                slug={slug}
                action={enviarFormularioObreiroDireto}
                ministries={inviteMinistries}
                schools={inviteSchools}
                fixedDestination={fixedMinistryId ? {
                  type: 'ministry',
                  id: fixedMinistryId,
                  label: allMinistries.find(m => m.id === fixedMinistryId)?.name ?? 'seu ministério',
                } : undefined}
                publicLinkAction={isManagement ? handleCopyServirLink : undefined}
                inviteLinkAction={getInviteLinkAction.bind(null, slug)}
                inviteLinksPreload={getActiveInviteLinks(slug, orgId, fixedMinistryId
                  ? [{ type: 'ministry', id: fixedMinistryId }]
                  : [
                      ...inviteMinistries.map(m => ({ type: 'ministry' as const, id: m.id })),
                      ...inviteSchools.map(sc => ({ type: 'school' as const, id: sc.id })),
                    ])}
              />
            </StaffInviteCard>
          ) : null}
          openClasses={openClasses.map(c => ({
            id: c.id,
            school_id: c.school_id,
            name: c.name,
            starts_at: c.starts_at,
            schoolName: c.schools?.name ?? null,
          }))}
          allSchools={allSchools}
          allMinistries={allMinistries}
          canWrite={canWrite}
          canWriteEted={canWriteEted}
          canWriteObreiro={canWriteObreiro}
          allowedSchoolIds={allowedSchoolIds}
          quota={quota}
          initialQuery={q ?? ''}
          scope={scope}
          updateStatus={updateStatus}
          recusar={recusar}
          aprovar={aprovar}
          salvarPalavraLider={salvarPalavraLider}
          assumirPreInscricaoObreiro={assumirPreInscricaoObreiro}
          disponibilizarFormulario={disponibilizarFormulario}
          disponibilizarFormularioObreiro={disponibilizarFormularioObreiro}
          editarPreInscricao={editarPreInscricao}
          editarPreInscricaoObreiro={editarPreInscricaoObreiro}
          marcarRecebidoExternamente={marcarRecebidoExternamente}
          marcarRecebidoExternamenteObreiro={marcarRecebidoExternamenteObreiro}
          encaminharParaEscola={encaminharParaEscola}
          encaminharParaMinisterio={encaminharParaMinisterio}
          reencaminharObreiro={reencaminharObreiro}
          solicitarTransferenciaEscola={solicitarTransferenciaEscola}
          solicitarTransferenciaObreiro={solicitarTransferenciaObreiro}
        />
        </Suspense>

      </main>
    </>
  )
}
