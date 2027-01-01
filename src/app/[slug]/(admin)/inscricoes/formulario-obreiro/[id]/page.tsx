import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { getRolePreview } from '@/lib/role-preview'
import { canReviewStaffApplication } from '@/lib/auth/unit-access'
import { KeyRound, Paperclip } from 'lucide-react'
import { PipelineStepper } from '@/components/inscricoes/PipelineStepper'
import { ContactButtons } from '@/components/inscricoes/ContactButtons'
import { OBREIRO_STAGE_LABELS, obreiroStagesFromFlags } from '@/components/inscricoes/pipelineStages'
import { AvancarEtapaControl, AdvanceHistoryList } from '@/components/inscricoes/AvancarEtapaControl'
import { DocumentPreviewGrid } from '@/components/inscricoes/DocumentPreviewGrid'
import { IncompleteFormLinkCard } from '@/components/inscricoes/IncompleteFormLinkCard'
import { getStageAdvances, resolveAdvancerNames } from '@/lib/pipelineStageAdvance'
import { fillMissingPfCodes } from '@/lib/background-checks/certidaoCode'
import BackgroundChecksSection from './BackgroundChecksSection'
import { PularReferencia } from './PularReferencia'
import { answerLabel } from '@/lib/inscricoes/answerLabel'
import { ConferirReferencia } from './ConferirReferencia'
import { LODGING_ANSWERS } from '@/lib/staff/lodgingAnswer'
import { birthDateLabel, dateFieldLabel } from '@/lib/age'
import { completionContext, incompleteSections } from '@/lib/staff/staffFormCompletion'
import { QuemResponde } from './QuemResponde'
import { RespostasAnteriores } from './RespostasAnteriores'
import { getOtherLeader, getRecentLeader, getReferenceContact, REFERENCE_OPEN_STATUSES, type ReferenceContact } from '@/lib/staff/referenceContact'
import { ResponsavelReferenceGate } from './ResponsavelReferenceGate'
import { HospedagemHandoffCard } from './HospedagemHandoffCard'
import { HospedagemSolicitacaoCard } from './HospedagemSolicitacaoCard'
import { HospedagemGate } from './HospedagemGate'
import { avancarEtapaObreiro, editarSecaoObreiro, reenviarLinkFormularioObreiro, reenviarEmailFormularioObreiro, editarEmailInteresseObreiro, validarReadmissaoLider } from './actions'
import { RefreshOnFocus } from '@/components/ui/RefreshOnFocus'
import { ScrollToHash } from '@/components/ui/ScrollToHash'
import { StickyPageHeader } from '@/components/inscricoes/StickyPageHeader'
import { SectionCard } from '@/components/inscricoes/SectionCard'
import { getPersonFinanceSummary, type PersonFinanceSummary } from '@/lib/finance/personFinanceStatus'
import { PersonFinanceBadge } from '@/components/finance/PersonFinanceBadge'
import { SectionNav, type SectionNavItem } from '@/components/inscricoes/SectionNav'
import { finalizarObreiroCore } from '@/lib/staff/finalizarObreiro'
import { adicionarTelefonePessoa, marcarCredencialEnviada } from '../../../pessoas/[personId]/acesso/actions'
import { AprovarObreiroButton } from './AprovarObreiroButton'
import { computeObreiroPendencias, getReadmission } from '@/lib/staff/obreiroPendencias'
import { getRequiredDocuments, hideConversations } from '@/lib/org-documents/pending'
import { DocumentosStatusList } from '@/components/org-documents/DocumentosStatusList'
import { isCheckOpen } from '@/lib/background-checks/documents'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { CrossOrgHistoryCard } from '@/components/people/CrossOrgHistoryCard'
import { getStaffRequestsByIds, destinationLabels, OPINION_LABELS, OPINION_COLORS } from '@/lib/students/staffRequest'
import { loadCrossOrgForApplication } from '@/lib/people/crossOrgHistory'
import { FORM_FIELD_LABEL, SECTIONS, type FormField } from './formSections'
import { EditableFormSection } from '@/components/inscricoes/EditableFormSection'
import { canEditStaffApplicationData } from '@/lib/auth/permissions'
import { REF_FIELD_ORDER, orderedRefEntries, formatRefFieldLabel, hasMinorsConductAlert, formatRefFieldValue } from '@/lib/staff/referenceDisplay'

type Props = { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ aprovar?: string }> }

function fmtDateBR(value: string) {
  return new Date(value.length === 10 ? `${value}T12:00:00` : value).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

// "Escolas/especializações JOCUM" passou a ser uma lista (nome + mês/ano de
// conclusão) serializada como JSON dentro do mesmo campo de texto — aceita
// também o formato antigo (texto livre) salvo antes dessa mudança.
type InstitutionSchoolRow = { escola: string; base: string; pais: string; mesAno: string }

function parseInstitutionSchools(value: unknown): InstitutionSchoolRow[] {
  if (typeof value !== 'string' || !value.trim()) return []
  try {
    const parsed = JSON.parse(value)
    if (Array.isArray(parsed)) {
      return parsed
        .map((r: unknown) => {
          const row = (r ?? {}) as Partial<InstitutionSchoolRow>
          return { escola: row.escola ?? '', base: row.base ?? '', pais: row.pais ?? '', mesAno: row.mesAno ?? '' }
        })
        .filter(r => r.escola.trim())
    }
  } catch { /* valor legado em texto livre */ }
  return [{ escola: value, base: '', pais: '', mesAno: '' }]
}

function formatMesAno(mesAno: string): string {
  const legacy = mesAno.match(/^(\d{4})-(\d{2})$/)
  return legacy ? `${legacy[2]}/${legacy[1]}` : mesAno
}

type LanguageRow = { idioma: string; fluencia: string }

const FLUENCY_LABELS: Record<string, string> = {
  nativo: 'nativo', basico: 'básico', intermediario: 'intermediário', avancado: 'avançado', fluente: 'fluente',
}

function parseLanguages(value: unknown): LanguageRow[] {
  if (typeof value !== 'string' || !value.trim()) return []
  try {
    const parsed = JSON.parse(value)
    if (Array.isArray(parsed)) {
      return parsed
        .map((r: unknown, i: number) => {
          const row = (r ?? {}) as Partial<LanguageRow>
          return { idioma: row.idioma ?? '', fluencia: row.fluencia || (i === 0 ? 'nativo' : '') }
        })
        .filter(r => r.idioma.trim())
    }
  } catch { /* nada a exibir */ }
  return []
}

function anosDesde(dateStr: string): number | null {
  const then = new Date(dateStr + 'T00:00:00')
  if (Number.isNaN(then.getTime())) return null
  const now = new Date()
  let years = now.getFullYear() - then.getFullYear()
  const beforeAnniversary = now.getMonth() < then.getMonth() ||
    (now.getMonth() === then.getMonth() && now.getDate() < then.getDate())
  if (beforeAnniversary) years -= 1
  return years >= 0 ? years : null
}

type ChildRow = { nome: string; sexo: string; data_nascimento: string }

function parseChildren(value: unknown): ChildRow[] {
  if (typeof value !== 'string' || !value.trim()) return []
  try {
    const parsed = JSON.parse(value)
    if (Array.isArray(parsed)) {
      return parsed
        .map((r: unknown) => {
          const row = (r ?? {}) as Partial<ChildRow>
          return { nome: row.nome ?? '', sexo: row.sexo ?? '', data_nascimento: row.data_nascimento ?? '' }
        })
        .filter(r => r.nome.trim())
    }
  } catch { /* valor legado em texto livre */ }
  return [{ nome: value, sexo: '', data_nascimento: '' }]
}


function FieldRow({ label, value, type }: { label: string; value: unknown; type?: FormField['type'] }) {
  if (type === 'date_anos') {
    const str = typeof value === 'string' ? value.trim() : ''
    if (!str) return null
    const anos = anosDesde(str)
    const formatted = new Date(str + 'T00:00:00').toLocaleDateString('pt-BR')
    return (
      <div className="py-2.5 border-b border-gray-50 last:border-0">
        <p className="text-xs font-medium text-gray-400 mb-0.5">{label}</p>
        <p className="text-sm text-gray-800">{formatted}{anos !== null ? ` — ${anos} ano(s) de casados` : ''}</p>
      </div>
    )
  }
  if (type === 'children') {
    const rows = parseChildren(value)
    if (!rows.length) return null
    return (
      <div className="py-2.5 border-b border-gray-50 last:border-0">
        <p className="text-xs font-medium text-gray-400 mb-0.5">{label} <span className="text-amber-700 font-semibold">({rows.length})</span></p>
        <div className="text-sm text-gray-800 space-y-0.5">
          {rows.map((r, i) => {
            const sexoLabel = r.sexo === 'M' ? 'Masculino' : r.sexo === 'F' ? 'Feminino' : ''
            const nascimento = birthDateLabel(r.data_nascimento)
            const details = [sexoLabel, nascimento].filter(Boolean).join(' · ')
            return <p key={i}>{r.nome}{details ? ` — ${details}` : ''}</p>
          })}
        </div>
      </div>
    )
  }
  if (type === 'warning') {
    const str = typeof value === 'string' ? value.trim() : ''
    if (!str) return null
    return (
      <div className="my-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5">
        <p className="text-xs font-semibold text-amber-800">⚠ {label}</p>
        <p className="text-sm text-amber-900 mt-0.5 whitespace-pre-wrap leading-relaxed">{str}</p>
      </div>
    )
  }
  if (type === 'languages') {
    const rows = parseLanguages(value)
    if (!rows.length) return null
    return (
      <div className="py-2.5 border-b border-gray-50 last:border-0">
        <p className="text-xs font-medium text-gray-400 mb-0.5">{label}</p>
        <div className="text-sm text-gray-800 space-y-0.5">
          {rows.map((r, i) => (
            <p key={i}>{r.idioma}{r.fluencia ? ` — ${FLUENCY_LABELS[r.fluencia] ?? r.fluencia}` : ''}</p>
          ))}
        </div>
      </div>
    )
  }
  if (type === 'institution_schools') {
    const rows = parseInstitutionSchools(value)
    if (!rows.length) return null
    return (
      <div className="py-2.5 border-b border-gray-50 last:border-0">
        <p className="text-xs font-medium text-gray-400 mb-0.5">{label}</p>
        <div className="text-sm text-gray-800 space-y-0.5">
          {rows.map((r, i) => {
            const details = [r.base, r.pais, r.mesAno ? formatMesAno(r.mesAno) : ''].filter(Boolean).join(' · ')
            return <p key={i}>{r.escola}{details ? ` — ${details}` : ''}</p>
          })}
        </div>
      </div>
    )
  }
  const str = typeof value === 'string' ? value.trim() : ''
  if (!str) return null
  return (
    <div className="py-2.5 border-b border-gray-50 last:border-0">
      <p className="text-xs font-medium text-gray-400 mb-0.5">{label}</p>
      {type === 'textarea'
        ? <p className="text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">{str}</p>
        : <p className="text-sm text-gray-800">{str}</p>
      }
    </div>
  )
}

function TrocaInfo({ contact }: { contact: ReferenceContact }) {
  if (!contact.swap) return null
  return (
    <p className="mt-1.5 text-xs text-gray-600">
      Pedido passado para {contact.nome}{contact.swap.byName ? ` por ${contact.swap.byName}` : ''} em{' '}
      {new Date(contact.swap.at).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.
      {contact.swap.originalName ? ` O candidato tinha indicado ${contact.swap.originalName}.` : ''}
    </p>
  )
}

const STATUS_COLORS: Record<string, string> = {
  rascunho: 'bg-gray-100 text-gray-600',
  enviado: 'bg-blue-100 text-blue-700',
  em_analise: 'bg-yellow-100 text-yellow-700',
  aprovado: 'bg-green-100 text-green-700',
  reprovado: 'bg-red-100 text-red-700',
  cancelado: 'bg-gray-100 text-gray-500',
}
const STATUS_LABELS: Record<string, string> = {
  rascunho: 'Rascunho', enviado: 'Enviado', em_analise: 'Em análise',
  aprovado: 'Aprovado', reprovado: 'Reprovado', cancelado: 'Cancelado',
}

// Nome da mãe para as certidões: da inscrição antiga de aluno ou, se o
// contato de emergência do formulário for a mãe, o nome dele.
function nomeMaeParaConsulta(s2: Record<string, string>, fromStudentApp: string | null): { nomeMae: string | null; nomeMaeOrigem: string | null; maeNaoConsta: boolean } {
  const proprio = (s2.nome_mae ?? '').trim()
  if (proprio) return { nomeMae: proprio, nomeMaeOrigem: null, maeNaoConsta: false }
  if (s2.nome_mae_nao_consta === 'sim') return { nomeMae: null, nomeMaeOrigem: null, maeNaoConsta: true }
  if (fromStudentApp) return { nomeMae: fromStudentApp, nomeMaeOrigem: 'da inscrição de aluno', maeNaoConsta: false }
  const parentesco = (s2.emergencia_parentesco ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const nome = (s2.emergencia_nome ?? '').trim()
  if (nome && parentesco === 'mae') return { nomeMae: nome, nomeMaeOrigem: 'do contato de emergência', maeNaoConsta: false }
  return { nomeMae: null, nomeMaeOrigem: null, maeNaoConsta: false }
}

export default async function FormularioObreiroViewerPage({ params, searchParams }: Props) {
  const { slug, id } = await params
  const { aprovar } = await searchParams

  const supabase = await createClient()
  const sb = createAdminClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) notFound()

  // Consultas independentes vão juntas (Promise.all): cada ida ao banco é uma
  // viagem de rede, e em fila elas somavam segundos na abertura da tela.
  const [{ data: org }, { data: orgUsers }] = await Promise.all([
    supabase.from('organizations').select('id, staff_friend_reference_required').eq('slug', slug).single(),
    supabase.from('organization_users').select('organization_id, roles(name)').eq('user_id', user.id).eq('active', true),
  ])
  if (!org) notFound()

  const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const superadminRow = memberships.find(r => r.roles?.name === 'superadmin')
  const currentOrgRow = memberships.find(r => r.organization_id === org.id)
  const realRole = superadminRow?.roles?.name ?? currentOrgRow?.roles?.name ?? ''
  const preview = await getRolePreview(realRole)
  const userRole = preview?.role ?? realRole
  const canManageChecks = ['superadmin', 'admin_base', 'lider_base', 'dh'].includes(userRole)
  const canManagePastorSkip = ['superadmin', 'admin_base', 'dh'].includes(userRole)
  // Corrigir os dados do formulário (lápis das seções e tela de edição): só DH.
  const canEditForm = canEditStaffApplicationData(userRole)

  const { data: app } = await sb
    .from('staff_applications')
    .select(`
      id, status, form_data, applied_at,
      organization_id, school_id, ministry_id, person_id, interest_form_id,
      pastor_reference_skip_reason, pastor_reference_skipped_by, pastor_reference_skipped_at,
      amigo_reference_skip_reason, amigo_reference_skipped_by, amigo_reference_skipped_at,
      hospedagem_skip_reason, hospedagem_skipped_by, hospedagem_skipped_at,
      edited_by, edited_at, leader_accepted_at, leader_accepted_by,
      people(full_name),
      ministries(name),
      staff_interest_forms(id, full_name, email, phone, language)
    `)
    .eq('id', id)
    .eq('organization_id', org.id)
    .single()

  if (!app) notFound()

  // Acesso é por VÍNCULO com a escola/ministério de destino da candidatura,
  // não pelo papel principal — ver comentário em lib/auth/unit-access.ts.
  const allowed = await canReviewStaffApplication({ userId: user.id, orgId: org.id, role: userRole, preview }, app.school_id, app.ministry_id)
  if (!allowed) notFound()

  const formData = (app.form_data as Record<string, unknown>) ?? {}
  const ministry = app.ministries as unknown as { name: string } | null
  const preform = app.staff_interest_forms as unknown as { id?: string; full_name?: string; email?: string; phone?: string; language?: string | null } | null
  const pessoa = app.people as unknown as { full_name: string } | null
  const nomeCandidato = (formData.s2 as Record<string, string> | undefined)?.nome ?? preform?.full_name ?? pessoa?.full_name ?? '—'

  const DOCUMENT_LABELS: Record<string, string> = {
    doc_foto: 'Foto pessoal',
    doc_rg_frente: 'RG (frente)',
    doc_rg_verso: 'RG (verso)',
    doc_passaporte: 'Passaporte',
    doc_id_outro: 'Outro documento de identificação',
    doc_antecedentes_exterior: 'Certidão de antecedentes (exterior)',
    doc_antecedentes_pf: 'Certidão de antecedentes (Polícia Federal)',
    doc_certidao_casamento: 'Certidão de casamento',
    doc_certidao_casamento_s10: 'Certidão de casamento',
  }
  const s3Docs = (formData.s3 as Record<string, { path?: string; name?: string; type?: string }> | undefined) ?? {}
  const s10Docs = (formData.s10 as Record<string, { path?: string; name?: string; type?: string }> | undefined) ?? {}

  async function userDisplayName(userId: string | null): Promise<string | null> {
    if (!userId) return null
    const { data } = await sb.auth.admin.getUserById(userId)
    return (data.user?.user_metadata?.full_name as string | undefined) ?? data.user?.email ?? null
  }

  // Readmissão: já foi obreiro aqui; dados recuperados do último cadastro e
  // a liderança precisa validar o retorno de novo (ver staffApplicationInvite).
  const readmissao = getReadmission(app.form_data)
  type LastTermination = { created_at: string; last_unit_label: string | null }
  const isLiderMinisterio = userRole === 'lider_ministerio'

  // Tudo daqui pra baixo só depende da candidatura já carregada: vai junto,
  // em paralelo, em vez de uma consulta esperando a outra.
  const [
    crossOrg,
    exAluno,
    [skippedByName, editedByName, hospedagemSkippedByName, amigoSkippedByName],
    studentReq,
    readm,
    documentEntries,
    { data: refs },
    leaderMinistryId,
    { data: hospRequest },
    { data: backgroundChecks },
    stageAdvances,
    orgDocuments,
  ] = await Promise.all([
    // Passagens por outras instituições do SISGO + CPF duplicado aqui: só a
    // gestão (quem decide a entrada). Ver lib/people/crossOrgHistory.ts.
    canManageChecks
      ? loadCrossOrgForApplication({
        organizationId: app.organization_id, applicationType: 'obreiro', applicationId: app.id,
        personId: app.person_id, formData: app.form_data, submitted: app.status !== 'rascunho', slug,
      })
      : Promise.resolve({ places: [], sameOrgPeople: [] } as Awaited<ReturnType<typeof loadCrossOrgForApplication>>),
    (async () => {
      if (!canManageChecks || !app.person_id) return { wasStudentBefore: false, summary: null as PersonFinanceSummary | null, nomeMae: null as string | null }
      const [{ data: priorStudentProfile }, summary, { data: priorStudentApp }] = await Promise.all([
        sb.from('student_profiles').select('id').eq('person_id', app.person_id).limit(1).maybeSingle(),
        getPersonFinanceSummary(app.organization_id, app.person_id),
        // O formulário de obreiro não pergunta o nome da mãe; o de aluno sim
        // (s7.nome_mae). A certidão da PF exige esse dado.
        sb.from('school_applications').select('nome_mae:form_data->s7->>nome_mae')
          .eq('person_id', app.person_id).not('form_data->s7->>nome_mae', 'is', null)
          .order('created_at', { ascending: false }).limit(1).maybeSingle(),
      ])
      const nomeMae = ((priorStudentApp as { nome_mae?: string | null } | null)?.nome_mae ?? '').trim() || null
      return { wasStudentBefore: !!priorStudentProfile, summary, nomeMae }
    })(),
    Promise.all([
      userDisplayName(app.pastor_reference_skipped_by),
      userDisplayName(app.edited_by),
      userDisplayName(app.hospedagem_skipped_by),
      userDisplayName(app.amigo_reference_skipped_by),
    ]),
    // Veio do pedido de um aluno da ETED (migration 178): mostra o parecer do
    // líder da escola, que foi dado antes de chegar aqui.
    (async () => {
      if (!app.interest_form_id) return { request: null, destination: '' }
      const { data: sif } = await sb.from('staff_interest_forms').select('student_staff_request_id').eq('id', app.interest_form_id).maybeSingle()
      const reqId = (sif as { student_staff_request_id: string | null } | null)?.student_staff_request_id
      if (!reqId) return { request: null, destination: '' }
      const request = (await getStaffRequestsByIds([reqId])).get(reqId) ?? null
      return { request, destination: request ? (await destinationLabels([request]))(request) : '' }
    })(),
    (async () => {
      const empty = { lastTermination: null as LastTermination | null, leaderName: null as string | null, canValidate: false }
      if (!readmissao) return empty
      const [{ data: lastTerm }, leaderName] = await Promise.all([
        app.person_id
          ? sb.from('staff_terminations').select('created_at, last_unit_label').eq('organization_id', app.organization_id)
            .eq('person_id', app.person_id).order('created_at', { ascending: false }).limit(1).maybeSingle()
          : Promise.resolve({ data: null }),
        userDisplayName(app.leader_accepted_by),
      ])
      let canValidate = false
      if (!app.leader_accepted_at) {
        canValidate = ['superadmin', 'admin_base', 'lider_base'].includes(userRole)
        if (!canValidate) {
          const [ministryLeader, schoolLeader] = await Promise.all([
            app.ministry_id
              ? sb.from('ministry_leaders').select('id', { count: 'exact', head: true }).eq('ministry_id', app.ministry_id).eq('user_id', user.id)
              : Promise.resolve({ count: 0 }),
            app.school_id
              ? sb.from('school_leaders').select('id', { count: 'exact', head: true }).eq('school_id', app.school_id).eq('user_id', user.id)
              : Promise.resolve({ count: 0 }),
          ])
          canValidate = (ministryLeader.count ?? 0) > 0 || (schoolLeader.count ?? 0) > 0
        }
      }
      return { lastTermination: lastTerm as LastTermination | null, leaderName, canValidate }
    })(),
    Promise.all(
      [...Object.entries(s3Docs), ...Object.entries(s10Docs)]
        // A miniatura (…_miniatura) é só para a visualização rápida da certidão.
        .filter(([key, doc]) => !!doc?.path && !key.endsWith('_miniatura'))
        .map(async ([key, doc]) => {
          const { data } = await sb.storage.from('staff-application-documents').createSignedUrl(doc.path!, 60 * 60)
          return { key, label: DOCUMENT_LABELS[key] ?? key, doc, url: data?.signedUrl ?? null }
        })
    ),
    sb.from('reference_forms')
      .select('type, status, form_data, reviewed_at, reviewed_by, review_notes, previous_answers')
      .eq('staff_application_id', id)
      .order('created_at', { ascending: true }),
    (async () => {
      if (!isLiderMinisterio) return null
      if (preview?.ministryId) return preview.ministryId
      const { data } = await supabase.from('ministry_leaders').select('ministry_id').eq('user_id', user.id).limit(1).single()
      return (data?.ministry_id as string | undefined) ?? null
    })(),
    sb.from('service_requests')
      .select('status, requested_arrival_date, requested_departure_date, description, resolution_notes')
      .eq('staff_application_id', id)
      .eq('request_type', 'hospedagem_obreiro')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb.from('background_checks')
      .select('id, check_type, country, status, issued_at, expires_at, notes, flagged_concern, document_path, document_thumb_path, document_name, document_mime, document_size, document_code')
      .eq('staff_application_id', id)
      .order('created_at', { ascending: true }),
    getStageAdvances(sb, 'obreiro', id),
    getRequiredDocuments(sb, {
      organizationId: app.organization_id, audiences: ['obreiro'], personIds: [app.person_id], staffApplicationId: app.id,
    }).then(docs => canManageChecks ? docs : hideConversations(docs)),
  ])

  const wasStudentBefore = exAluno.wasStudentBefore
  const exAlunoFinanceSummary = exAluno.summary
  const studentRequest = studentReq.request
  const studentRequestDestination = studentReq.destination
  const readmLastTermination = readm.lastTermination
  const readmLeaderName = readm.leaderName
  const canValidateReadmission = readm.canValidate

  const pastorRef = refs?.find(r => r.type === 'pastor')
  const amigoRef = refs?.find(r => r.type === 'amigo')
  const liderancaRef = refs?.find(r => r.type === 'lideranca_experiencia')
  const responsavelRef = refs?.find(r => r.type === 'responsavel')
  const s2ForIdade = (formData.s2 as Record<string, string> | undefined) ?? {}
  const isMinorCandidate = (() => {
    const dateStr = s2ForIdade.data_nascimento
    if (!dateStr) return false
    const then = new Date(dateStr + 'T00:00:00')
    if (Number.isNaN(then.getTime())) return false
    const now = new Date()
    let years = now.getFullYear() - then.getFullYear()
    const beforeAnniversary = now.getMonth() < then.getMonth() ||
      (now.getMonth() === then.getMonth() && now.getDate() < then.getDate())
    if (beforeAnniversary) years -= 1
    return years >= 0 && years < 18
  })()

  const canRequestHospedagem = canManageChecks || (isLiderMinisterio && !!app.ministry_id && leaderMinistryId === app.ministry_id)

  const hospedagemResolved = hospRequest?.status === 'resolvido'
  const canHandoffHospedagem = canRequestHospedagem && hospedagemResolved

  let rooms: { id: string; name: string; floor: string | null; allocation_mode: string; beds: { id: string; label: string; status: string }[] }[] = []
  let existingAllocation: { roomName: string; bedLabel: string | null; checkIn: string; checkOut: string } | null = null
  if (canHandoffHospedagem) {
    // O status "resolvido" da solicitação só diz que a hospitalidade
    // confirmou ter vaga — não garante que um quarto/cama já foi de fato
    // registrado (dado antigo, criado antes de existir a alocação
    // obrigatória, por exemplo). Checa se já existe alocação de verdade
    // antes de repetir o formulário de criação.
    const [{ data: roomRows }, allocRes] = await Promise.all([
      sb.from('rooms')
        .select('id, name, allocation_mode, beds(id, label, status), floors(name)')
        .eq('organization_id', app.organization_id)
        .eq('status', 'ativo')
        .order('display_order', { ascending: true }),
      app.person_id
        ? sb.from('room_allocations')
          .select('check_in, check_out, rooms(name), beds(label)')
          .eq('person_id', app.person_id)
          .neq('status', 'cancelada')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        : Promise.resolve({ data: null }),
    ])
    rooms = ((roomRows ?? []) as unknown as Array<{ id: string; name: string; allocation_mode: string; beds: { id: string; label: string; status: string }[]; floors: { name: string } | null }>)
      .map(r => ({ id: r.id, name: r.name, floor: r.floors?.name ?? null, allocation_mode: r.allocation_mode, beds: r.beds }))
    const alloc = allocRes.data as unknown as { check_in: string; check_out: string; rooms: { name: string } | null; beds: { label: string } | null } | null
    if (alloc) {
      existingAllocation = { roomName: alloc.rooms?.name ?? '—', bedLabel: alloc.beds?.label ?? null, checkIn: alloc.check_in, checkOut: alloc.check_out }
    }
  }

  const sectionData = Object.entries(formData)
    .filter(([k]) => k.startsWith('s'))
    .reduce<Record<string, Record<string, string>>>((acc, [k, v]) => {
      acc[k] = (v as Record<string, string>) ?? {}
      return acc
    }, {})

  // Compat: candidaturas enviadas antes do campo "escolas_jocum" virar
  // "escolas_instituicao" (nome genérico, não amarrado à JOCUM) ainda têm o
  // valor salvo na chave antiga.
  if (sectionData.s2 && !sectionData.s2.escolas_instituicao && sectionData.s2.escolas_jocum) {
    sectionData.s2.escolas_instituicao = sectionData.s2.escolas_jocum
  }

  const allFields = Object.values(sectionData).reduce<Record<string, string>>((acc, sec) => ({ ...acc, ...sec }), {})

  // Encadeia as fontes de data de chegada: o que a hospitalidade/líder já
  // confirmou na solicitação tem prioridade; na ausência disso, usa o que o
  // próprio candidato informou no formulário — evita pedir de novo uma
  // informação que já existe.
  const candidateArrivalDate = allFields.data_chegada || allFields.data_inicio || null
  const defaultArrivalDate = hospRequest?.requested_arrival_date ?? candidateArrivalDate
  const defaultDepartureDate = hospRequest?.requested_departure_date ?? (allFields.modalidade_servico === 'temporario' && allFields.data_fim ? allFields.data_fim : null)
  const { data: activeStaff } = app.status === 'rascunho' && app.person_id
    ? await sb.from('staff_profiles').select('id').eq('person_id', app.person_id).eq('active', true).limit(1).maybeSingle()
    : { data: null }
  const isActiveStaff = !!activeStaff
  const lodgingAnswer = LODGING_ANSWERS.find(o => o.value === allFields.hospedagem_base)?.label ?? null

  // Certidões anexadas: miniatura e arquivo por URL assinada, só para quem
  // gerencia os antecedentes (dado sensível; os outros veem só "anexada").
  const [advancerNames, pastorReviewerName, amigoReviewerName, checkUrls] = await Promise.all([
    resolveAdvancerNames(sb, stageAdvances),
    userDisplayName(pastorRef?.reviewed_by ?? null),
    userDisplayName(amigoRef?.reviewed_by ?? null),
    (async () => {
      const urls = new Map<string, string>()
      const paths = canManageChecks
        ? (backgroundChecks ?? []).flatMap(c => [c.document_path, c.document_thumb_path]).filter((p): p is string => !!p)
        : []
      if (paths.length) {
        const { data } = await sb.storage.from('staff-application-documents').createSignedUrls(paths, 60 * 60)
        for (const row of data ?? []) if (row.path && row.signedUrl) urls.set(row.path, row.signedUrl)
      }
      return urls
    })(),
  ])
  // Atestado da PF anexado antes da leitura automática: lê o número agora (uma vez).
  if (canManageChecks && backgroundChecks?.length) await fillMissingPfCodes(sb, backgroundChecks)
  const checksForUi = (backgroundChecks ?? []).map(({ document_thumb_path, ...c }) => ({
    ...c,
    document_url: c.document_path ? checkUrls.get(c.document_path) ?? null : null,
    document_thumb_url: document_thumb_path ? checkUrls.get(document_thumb_path) ?? null : null,
  }))
  const advancedLabels = new Set(stageAdvances.map(a => a.to_stage))
  const amigoRequired = (org as { staff_friend_reference_required?: boolean }).staff_friend_reference_required !== false
  const naturalFlags = [
    true,
    // Rascunho tem respostas, mas a pessoa ainda não concluiu nem enviou.
    app.status !== 'rascunho',
    // Recomendação conclui com a resposta conferida pelo DH; quem foi
    // aprovado antes dessa regra não fica parado aqui.
    (pastorRef?.status === 'enviado' && !!pastorRef.reviewed_at) || !!app.pastor_reference_skip_reason || app.status === 'aprovado',
    (amigoRef?.status === 'enviado' && !!amigoRef.reviewed_at) || !!app.amigo_reference_skip_reason || app.status === 'aprovado',
    backgroundChecks !== null && backgroundChecks.length > 0 && !backgroundChecks.some(isCheckOpen),
    hospedagemResolved || !!app.hospedagem_skip_reason,
    app.status === 'aprovado',
  ]
  const stages = obreiroStagesFromFlags(naturalFlags.map((f, i) => f || advancedLabels.has(OBREIRO_STAGE_LABELS[i])), amigoRequired)
  const currentStageLabel = stages.find(s => s.status === 'current')?.label ?? null

  const sectionHasData = (section: (typeof SECTIONS)[number], sKey: string) => {
    const sData = sectionData[sKey] ?? {}
    return section.fields.some(f => {
      const v = sData[f.key] ?? allFields[f.key]
      return typeof v === 'string' && v.trim()
    })
  }
  // Seção vazia fica escondida — menos pra quem edita (DH), que preenche pelo lápis.
  const visibleSections = SECTIONS.map((section, sIdx) => ({ section, sIdx, sKey: `s${sIdx + 1}` }))
    .filter(({ section, sIdx, sKey }) => canEditForm || sIdx === 0 || sectionHasData(section, sKey))
  const showDocumentos = documentEntries.length > 0 || canEditForm
  // Pastor pendente (mesmo nunca solicitado) também mostra a seção: é lá que o DH registra o "pular etapa".
  const pastorPendente = pastorRef?.status !== 'enviado' && !app.pastor_reference_skip_reason && !['aprovado', 'reprovado', 'cancelado', 'excluido'].includes(app.status)
  const amigoPendente = amigoRequired && amigoRef?.status !== 'enviado' && !app.amigo_reference_skip_reason && !['aprovado', 'reprovado', 'cancelado', 'excluido'].includes(app.status)
  const canAskReference = REFERENCE_OPEN_STATUSES.includes(app.status)
  const pastorContact = getReferenceContact(formData, 'pastor')
  const amigoContact = getReferenceContact(formData, 'amigo')
  // Pedido à parte dos formulários antigos; hoje é um só, para quem o candidato escolhe.
  const liderancaContact = getRecentLeader(formData)
  const liderancaIsPastor = !!liderancaContact?.email && liderancaContact.email.toLowerCase() === pastorContact.email.toLowerCase()
  const showReferencias = !!(amigoPendente || app.amigo_reference_skip_reason || pastorRef || amigoRef || liderancaRef || app.pastor_reference_skip_reason || responsavelRef || isMinorCandidate || pastorPendente)
  const showHospitalidade = !!(canRequestHospedagem || app.hospedagem_skip_reason)
  const showExAlunoFinance = !!(wasStudentBefore && exAlunoFinanceSummary)
  const isFinal = ['aprovado', 'reprovado', 'cancelado', 'excluido'].includes(app.status)
  const pendencias = isFinal ? [] : computeObreiroPendencias({
    formSubmitted: app.status !== 'rascunho',
    pastorStatus: pastorRef?.status,
    pastorReviewed: !!pastorRef?.reviewed_at,
    pastorSkipped: !!app.pastor_reference_skip_reason,
    amigoRequired,
    amigoStatus: amigoRef?.status,
    amigoReviewed: !!amigoRef?.reviewed_at,
    amigoSkipped: !!app.amigo_reference_skip_reason,
    isMinor: isMinorCandidate,
    responsavelStatus: responsavelRef?.status,
    checks: backgroundChecks ?? [],
    documents: orgDocuments,
    hospStatus: hospRequest?.status,
    hospSkipped: !!app.hospedagem_skip_reason,
    leaderValidationMissing: !!readmissao && !app.leader_accepted_at,
  }).map(p => ({ ...p, prefill: stageAdvances.find(a => a.to_stage === p.stage)?.reason }))
  const alertSections = new Set(pendencias.map(p => p.sectionId))
  const sectionNavBase: SectionNavItem[] = [
    ...(app.status === 'rascunho' ? [{ id: 'formulario-incompleto', label: 'Falta enviar', pinned: true }] : []),
    ...(readmissao ? [{ id: 'readmissao', label: 'Readmissão' }] : []),
    ...(studentRequest ? [{ id: 'pedido-aluno', label: 'Pedido do aluno' }] : []),
    ...(showExAlunoFinance ? [{ id: 'financeiro-ex-aluno', label: 'Financeiro (ex-aluno)' }] : []),
    ...visibleSections.map(({ section, sKey }) => ({ id: `sec-${sKey}`, label: section.title })),
    ...(showDocumentos ? [{ id: 'documentos', label: 'Documentos' }] : []),
    ...(showReferencias ? [{ id: 'referencias', label: 'Referências' }] : []),
    { id: 'antecedentes', label: 'Antecedentes' },
    ...(orgDocuments.length > 0 ? [{ id: 'documentos-assinaturas', label: 'Assinaturas' }] : []),
    ...(showHospitalidade ? [{ id: 'hospitalidade', label: 'Hospitalidade' }] : []),
  ]
  const sectionNav = sectionNavBase.map(i => ({ ...i, alert: alertSections.has(i.id) }))
  const readyWithPendencias = currentStageLabel === 'Aprovado' && pendencias.length > 0

  // Atalho de aprovação no topo: só DH, só quando falta apenas aprovar.
  const canQuickApprove = canManagePastorSkip && currentStageLabel === 'Aprovado' && !!app.person_id && !isFinal
  async function finalizarObreiro(fd: FormData) {
    'use server'
    return finalizarObreiroCore(slug, fd)
  }

  return (
    <>
      <RefreshOnFocus />
      <ScrollToHash priorityId={app.status === 'rascunho' ? 'formulario-incompleto' : undefined} />
      <StickyPageHeader header={
      <header className="bg-white border-b border-gray-100 px-4 sm:px-6 py-4">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <div>
            <Link href={`/${slug}/inscricoes?tab=obreiro`} className="text-xs text-gray-400 hover:text-gray-600">
              ← Voltar às inscrições
            </Link>
            <div className="mt-0.5 flex items-center gap-2">
              <h1 className="text-lg font-bold text-gray-900">{nomeCandidato}</h1>
              <ContactButtons name={nomeCandidato} email={allFields.email || preform?.email} phone={allFields.celular || preform?.phone}
                subject={`Sua inscrição de obreiro${ministry ? ` - ${ministry.name}` : ''}`} />
            </div>
            <div className="flex items-center gap-2 mt-1">
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_COLORS[app.status] ?? 'bg-gray-100 text-gray-500'}`}>
                {STATUS_LABELS[app.status] ?? app.status}
              </span>
              {ministry && <span className="text-xs text-gray-400">{ministry.name}</span>}
              <span className="text-xs text-gray-300">
                {new Date(app.applied_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}
              </span>
            </div>
            <div className="mt-2">
              <PipelineStepper stages={stages} />
              {canManagePastorSkip && (
                <AvancarEtapaControl
                  currentStageLabel={currentStageLabel}
                  fixed={{ applicationId: id, organizationId: app.organization_id, slug }}
                  action={avancarEtapaObreiro}
                />
              )}
              <AdvanceHistoryList advances={stageAdvances} names={Object.fromEntries(advancerNames)} />
              {readyWithPendencias && (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                  ⚠ Pronto para aprovar, mas com {pendencias.length === 1 ? '1 pendência' : `${pendencias.length} pendências`}:{' '}
                  {pendencias.map(p => p.title).join(' · ')}
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            {/* Depois de aprovado: atalho pro login da pessoa (reenviar acesso, trocar e-mail). */}
            {app.status === 'aprovado' && canManageChecks && app.person_id && (
              <Link href={`/${slug}/pessoas/${app.person_id}/acesso`}
                className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-2 text-sm font-semibold text-indigo-700 transition-colors hover:bg-indigo-50">
                <KeyRound className="size-4" /> Acesso e senha
              </Link>
            )}
            {canQuickApprove && (
              <AprovarObreiroButton
                item={{
                  id, personId: app.person_id!, ministryId: app.ministry_id ?? null, nome: nomeCandidato,
                  email: allFields.email || preform?.email || null,
                  financeSummary: exAlunoFinanceSummary ?? null,
                }}
                orgId={app.organization_id}
                pendencias={pendencias}
                manualAdvances={stageAdvances.length}
                reviewTargetId={sectionNav[0].id}
                autoOpen={aprovar === '1'}
                finalizarObreiro={finalizarObreiro}
                addPhoneAction={adicionarTelefonePessoa.bind(null, app.person_id!)}
                markSentAction={marcarCredencialEnviada}
              />
            )}
          </div>
        </div>
        {app.edited_at && (
          <p className="max-w-3xl mx-auto text-xs text-gray-400 mt-1.5">
            Editado por {editedByName ?? 'um administrador'} em {new Date(app.edited_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}
          </p>
        )}
        <div className="max-w-3xl mx-auto">
          <SectionNav items={sectionNav} />
        </div>
      </header>
      }>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <CrossOrgHistoryCard places={crossOrg.places} sameOrgPeople={crossOrg.sameOrgPeople} slug={slug} />
        {studentRequest && (
          <SectionCard id="pedido-aluno" title="Pedido do aluno da ETED">
            <div className="space-y-3 text-sm text-gray-700">
              <p>
                Pediu para servir como obreiro no fim da {studentRequest.schoolName ?? 'escola'}
                {studentRequest.className ? ` (turma ${studentRequest.className})` : ''}, em{' '}
                {new Date(studentRequest.created_at).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.
                {' '}Onde quer servir: {studentRequestDestination}.
              </p>
              <p className="italic border-l-2 border-gray-200 pl-2 whitespace-pre-line">&ldquo;{studentRequest.motivation}&rdquo;</p>
              {studentRequest.leader_opinion && (
                <div className={`rounded-lg border px-3 py-2 ${OPINION_COLORS[studentRequest.leader_opinion]}`}>
                  <p className="font-semibold">
                    Parecer do líder da escola: {OPINION_LABELS[studentRequest.leader_opinion]}
                    {studentRequest.leaderName ? ` — ${studentRequest.leaderName}` : ''}
                    {studentRequest.leader_at ? `, ${new Date(studentRequest.leader_at).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}` : ''}
                  </p>
                  {studentRequest.leader_comment && <p className="mt-1 whitespace-pre-line">{studentRequest.leader_comment}</p>}
                </div>
              )}
            </div>
          </SectionCard>
        )}
        {readmissao && (
          <SectionCard id="readmissao" title="Readmissão">
            <div className="space-y-3 text-sm text-gray-700">
              <p>
                Esta pessoa já foi obreira aqui
                {readmissao.approved_at ? <> (aprovada em {fmtDateBR(readmissao.approved_at)})</> : null}
                {readmLastTermination ? <> e foi desligada em {fmtDateBR(readmLastTermination.created_at)}{readmLastTermination.last_unit_label ? <> ({readmLastTermination.last_unit_label})</> : null}</> : null}.
                {' '}Os dados pessoais, família, igreja e documentos vieram do último cadastro
                {readmissao.from_application_id && (
                  <> (<Link href={`/${slug}/inscricoes/formulario-obreiro/${readmissao.from_application_id}`} className="font-medium text-indigo-600 hover:underline">ver cadastro anterior</Link>)</>
                )}.
              </p>
              <ul className="space-y-1 text-xs">
                <li className={(formData.s2 as Record<string, string> | undefined)?.readm_endereco_revisado === 'sim' ? 'text-emerald-700' : 'text-gray-500'}>
                  {(formData.s2 as Record<string, string> | undefined)?.readm_endereco_revisado === 'sim' ? '✓ A pessoa revisou o endereço' : '○ Endereço ainda não revisado pela pessoa'}
                </li>
                {!!readmissao.documentos?.length && (
                  <li className={(formData.s10 as Record<string, string> | undefined)?.readm_documentos_revisados === 'sim' ? 'text-emerald-700' : 'text-gray-500'}>
                    {(formData.s10 as Record<string, string> | undefined)?.readm_documentos_revisados === 'sim'
                      ? `✓ A pessoa revisou os documentos recuperados (${readmissao.documentos.length})`
                      : `○ Documentos recuperados ainda não revisados pela pessoa (${readmissao.documentos.length})`}
                  </li>
                )}
              </ul>
              {app.leader_accepted_at ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  Retorno validado pela liderança{readmLeaderName ? ` (${readmLeaderName})` : ''} em {fmtDateBR(app.leader_accepted_at)}.
                </p>
              ) : (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-2">
                  <p className="text-xs text-amber-900">
                    <strong>Falta a validação da liderança.</strong> O líder do {app.school_id ? 'escola' : 'ministério'} de destino (ou a liderança da base) precisa confirmar que recebe essa pessoa de volta.
                  </p>
                  {canValidateReadmission && (
                    <form action={validarReadmissaoLider} className="space-y-2">
                      <input type="hidden" name="id" value={id} />
                      <input type="hidden" name="organization_id" value={app.organization_id} />
                      <input type="hidden" name="slug" value={slug} />
                      <textarea name="leader_word" rows={2} placeholder="Palavra sobre receber essa pessoa de volta (opcional)"
                        className="w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-amber-300" />
                      <label className="flex items-start gap-2 text-xs text-gray-600">
                        <input type="checkbox" name="leader_word_shared" className="mt-0.5" />
                        Enviar esta palavra ao obreiro, se for aceito
                      </label>
                      <SubmitButton pendingText="Validando…" className="rounded-lg bg-amber-600 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-700">
                        Validar o retorno
                      </SubmitButton>
                    </form>
                  )}
                </div>
              )}
            </div>
          </SectionCard>
        )}
        {showExAlunoFinance && exAlunoFinanceSummary && (
          <SectionCard id="financeiro-ex-aluno" title="Situação financeira (ex-aluno)">
            <p className="text-xs text-gray-500 mb-2">
              Este candidato já foi aluno da instituição — situação financeira para sua avaliação. Não bloqueia a aprovação.
            </p>
            <PersonFinanceBadge summary={exAlunoFinanceSummary} />
          </SectionCard>
        )}
        {app.status === 'rascunho' && (() => {
          const organizationId = app.organization_id
          async function handleResendEmail() {
            'use server'
            await reenviarEmailFormularioObreiro({ slug, organizationId, applicationId: id })
          }
          async function handleEditEmail(email: string) {
            'use server'
            await editarEmailInteresseObreiro({ organizationId, interestFormId: preform!.id!, email })
          }
          return (
            <IncompleteFormLinkCard
              id="formulario-incompleto" fillTogether
              title="Formulário ainda não concluído"
              reason="A pessoa parou no meio e ainda não enviou. A análise do DH começa quando ela concluir. Reenvie o e-mail ou mande o link: as respostas estão guardadas, e ela continua de onde falta. Se tiver dificuldade, abra o formulário e preencha junto com ela."
              missing={incompleteSections(formData, completionContext({
                isUpdatingExisting: isActiveStaff, orgRequiresFriend: amigoRequired, formData,
                pastorSkipped: !!app.pastor_reference_skip_reason, amigoSkipped: !!app.amigo_reference_skip_reason,
              })).map(({ section, started, missing }) => ({
                title: SECTIONS[section - 1]?.title ?? 'Documentos e aceite final',
                detail: !started ? 'não preenchida' : `falta: ${missing.map(k => FORM_FIELD_LABEL[k] ?? 'campo obrigatório').filter((l, i, all) => all.indexOf(l) === i).join(', ')}`,
              }))}
              onGenerateLink={reenviarLinkFormularioObreiro.bind(null, { slug, organizationId, applicationId: id })}
              email={preform?.email}
              onResendEmail={preform?.email ? handleResendEmail : undefined}
              onEditEmail={preform?.id ? handleEditEmail : undefined}
            />
          )
        })()}

        {visibleSections.map(({ section, sKey }) => {
          const sData = sectionData[sKey] ?? {}
          const editableFields = canEditForm
            ? section.fields.filter(f => !f.readOnly).map(f => ({ ...f, value: String(sData[f.key] ?? allFields[f.key] ?? '') }))
            : []
          return (
            <EditableFormSection key={sKey} id={`sec-${sKey}`} title={section.title}
              canEdit={canEditForm} fields={editableFields}
              save={editarSecaoObreiro.bind(null, { slug, organizationId: app.organization_id, applicationId: id, sectionKey: sKey })}>
              {sectionHasData(section, sKey) || section.fields.some(f => f.key === 'ministerio_escolhido' && ministry?.name)
                ? section.fields.map(f => (
                  <FieldRow key={f.key} label={f.label}
                    value={f.key === 'ministerio_escolhido' ? (ministry?.name ?? sData[f.key]) : f.input === 'date' && !f.type ? dateFieldLabel(f.key, sData[f.key] ?? allFields[f.key]) : answerLabel(sData[f.key] ?? allFields[f.key], f.options)}
                    type={f.type} />
                ))
                : <p className="pt-3 text-sm text-gray-400">Nada preenchido nesta seção.</p>}
            </EditableFormSection>
          )
        })}

        {showDocumentos && (
          <SectionCard id="documentos" title="Documentos enviados" headerAction={canEditForm ? (
            <Link href={`/${slug}/inscricoes/formulario-obreiro/${id}/editar`}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-gray-500 hover:bg-amber-50 hover:text-amber-700 transition-colors">
              <Paperclip className="size-3.5" /> Anexar / substituir
            </Link>
          ) : undefined}>
            <div className="pt-3">
              {documentEntries.length === 0 && <p className="text-sm text-gray-400">Nenhum documento enviado.</p>}
              <DocumentPreviewGrid
                documents={documentEntries.map(({ key, label, doc, url }) => ({
                  key, label, url, isImage: !!doc.type?.startsWith('image/'), fileName: doc.name ?? null,
                }))}
              />
            </div>
          </SectionCard>
        )}

        {/* Referências */}
        {showReferencias && (
          <SectionCard id="referencias" title="Referências">
            <div className="py-2">
              <p className="text-xs font-semibold text-gray-500 mb-1">Pastor / Líder (obrigatória)</p>
              <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${pastorRef?.status === 'enviado' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                {pastorRef?.status === 'enviado' ? 'Enviado' : app.pastor_reference_skip_reason ? 'Etapa pulada' : 'Pendente'}
              </span>
              <TrocaInfo contact={pastorContact} />
              {canAskReference && (pastorPendente || pastorRef?.status === 'enviado') && (
                <QuemResponde staffApplicationId={id} organizationId={app.organization_id} slug={slug} tipo="pastor"
                  contact={pastorContact} suggestion={getOtherLeader(formData)} candidateName={nomeCandidato} canEdit={canManagePastorSkip} answered={pastorRef?.status === 'enviado'} />
              )}
              {pastorRef?.status === 'enviado' && pastorRef.form_data && (
                <div className="mt-2 space-y-1">
                  {(pastorRef.form_data as Record<string, string>).conduta_menores === 'tem_preocupacao' && (
                    <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5">
                      ⚠ Referência sinalizou preocupação sobre conduta com menores
                    </p>
                  )}
                  {orderedRefEntries(pastorRef.form_data as Record<string, unknown>, REF_FIELD_ORDER.pastor).map(([k, v]) => (
                    <FieldRow key={k} label={formatRefFieldLabel(k)} value={formatRefFieldValue(String(v ?? ''))} />
                  ))}
                </div>
              )}
              {pastorRef?.status === 'enviado' && (
                <ConferirReferencia
                  key={pastorRef.reviewed_at ?? 'pendente'}
                  staffApplicationId={id} organizationId={app.organization_id} slug={slug} tipo="pastor"
                  reviewedAt={pastorRef.reviewed_at} reviewedByName={pastorReviewerName} notes={pastorRef.review_notes}
                  hasAlert={hasMinorsConductAlert(pastorRef.form_data)}
                  canReview={canManagePastorSkip}
                />
              )}
              <RespostasAnteriores tipo="pastor" answers={pastorRef?.previous_answers} />
              <PularReferencia
                tipo="pastor"
                staffApplicationId={id}
                organizationId={app.organization_id}
                slug={slug}
                status={pastorRef?.status === 'enviado' ? 'enviado' : 'pendente'}
                skipReason={app.pastor_reference_skip_reason}
                skippedByName={skippedByName}
                skippedAt={app.pastor_reference_skipped_at}
                readOnly={!canManagePastorSkip}
                canUndo={canManagePastorSkip && canAskReference}
              />
            </div>
            {liderancaRef && (
              <div className="py-2 border-t border-gray-50">
                <p className="text-xs font-semibold text-gray-500 mb-1">Liderança da experiência recente (escola/missão)</p>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${liderancaRef.status === 'enviado' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'}`}>
                  {liderancaRef.status === 'enviado' ? 'Enviado' : 'Não obrigatória'}
                </span>
                {liderancaRef.status !== 'enviado' && (
                  <p className="mt-1.5 text-xs text-gray-600">
                    {liderancaIsPastor && pastorRef?.status === 'enviado'
                      ? `${liderancaContact.nome} já respondeu a recomendação acima. Não precisa responder de novo.`
                      : `${liderancaContact?.nome ? `Pedido enviado para ${liderancaContact.nome}, sem resposta` : 'Sem resposta'}. Não impede a aprovação.`}
                  </p>
                )}
                {liderancaRef.status === 'enviado' && liderancaRef.form_data && (
                  <div className="mt-2 space-y-1">
                    {(liderancaRef.form_data as Record<string, string>).conduta_menores === 'tem_preocupacao' && (
                      <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5">
                        ⚠ Referência sinalizou preocupação sobre conduta com menores
                      </p>
                    )}
                    {orderedRefEntries(liderancaRef.form_data as Record<string, unknown>, REF_FIELD_ORDER.lideranca).map(([k, v]) => (
                      <FieldRow key={k} label={formatRefFieldLabel(k)} value={formatRefFieldValue(String(v ?? ''))} />
                    ))}
                  </div>
                )}
              </div>
            )}
            {(amigoRef || amigoPendente || app.amigo_reference_skip_reason) && (
              <div className="py-2 border-t border-gray-50">
                <p className="text-xs font-semibold text-gray-500 mb-1">Amigo{amigoRequired ? ' (obrigatória)' : ''}</p>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${amigoRef?.status === 'enviado' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                  {amigoRef?.status === 'enviado' ? 'Enviado' : app.amigo_reference_skip_reason ? 'Etapa pulada' : 'Pendente'}
                </span>
                <TrocaInfo contact={amigoContact} />
                {canAskReference && (amigoPendente || amigoRef?.status === 'enviado') && (
                  <QuemResponde staffApplicationId={id} organizationId={app.organization_id} slug={slug} tipo="amigo"
                    contact={amigoContact} candidateName={nomeCandidato} canEdit={canManagePastorSkip} answered={amigoRef?.status === 'enviado'} />
                )}
                {amigoRef?.status === 'enviado' && amigoRef.form_data && (
                  <div className="mt-2 space-y-1">
                    {(amigoRef.form_data as Record<string, string>).conduta_menores === 'tem_preocupacao' && (
                      <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5">
                        ⚠ Referência sinalizou preocupação sobre conduta com menores
                      </p>
                    )}
                    {orderedRefEntries(amigoRef.form_data as Record<string, unknown>, REF_FIELD_ORDER.amigo).map(([k, v]) => (
                      <FieldRow key={k} label={formatRefFieldLabel(k)} value={formatRefFieldValue(String(v ?? ''))} />
                    ))}
                  </div>
                )}
                {amigoRef?.status === 'enviado' && (
                  <ConferirReferencia
                    key={amigoRef.reviewed_at ?? 'pendente'}
                    staffApplicationId={id} organizationId={app.organization_id} slug={slug} tipo="amigo"
                    reviewedAt={amigoRef.reviewed_at} reviewedByName={amigoReviewerName} notes={amigoRef.review_notes}
                    hasAlert={hasMinorsConductAlert(amigoRef.form_data)}
                    canReview={canManagePastorSkip}
                  />
                )}
                <RespostasAnteriores tipo="amigo" answers={amigoRef?.previous_answers} />
                <PularReferencia
                  tipo="amigo"
                  staffApplicationId={id}
                  organizationId={app.organization_id}
                  slug={slug}
                  status={amigoRef?.status === 'enviado' ? 'enviado' : 'pendente'}
                  skipReason={app.amigo_reference_skip_reason}
                  skippedByName={amigoSkippedByName}
                  skippedAt={app.amigo_reference_skipped_at}
                  readOnly={!canManagePastorSkip || !amigoPendente}
                  canUndo={canManagePastorSkip && canAskReference}
                />
              </div>
            )}
            {(responsavelRef || isMinorCandidate) && (
              <div className="py-2 border-t border-gray-50">
                <p className="text-xs font-semibold text-gray-500 mb-1">Autorização do responsável (candidato menor de idade)</p>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${responsavelRef?.status === 'enviado' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                  {responsavelRef?.status === 'enviado' ? 'Enviado' : 'Pendente'}
                </span>
                {responsavelRef?.status === 'enviado' && responsavelRef.form_data && (
                  <div className="mt-2 space-y-1">
                    {(responsavelRef.form_data as Record<string, unknown>).resolvido_manualmente === true && (
                      <p className="text-xs font-medium text-gray-500">Resolvido manualmente pelo DH</p>
                    )}
                    {orderedRefEntries(responsavelRef.form_data as Record<string, unknown>, REF_FIELD_ORDER.responsavel).map(([k, v]) => (
                      <FieldRow key={k} label={formatRefFieldLabel(k)} value={formatRefFieldValue(String(v ?? ''))} />
                    ))}
                  </div>
                )}
                <ResponsavelReferenceGate
                  staffApplicationId={id}
                  organizationId={app.organization_id}
                  slug={slug}
                  status={responsavelRef?.status === 'enviado' ? 'enviado' : 'pendente'}
                  readOnly={!canManagePastorSkip}
                />
              </div>
            )}
          </SectionCard>
        )}

        {/* Verificação de antecedentes */}
        <SectionCard id="antecedentes" title="Verificação de Antecedentes">
          <BackgroundChecksSection
            checks={checksForUi}
            candidate={{
              nome: nomeCandidato === '—' ? null : nomeCandidato,
              cpf: s2ForIdade.cpf || null,
              dataNascimento: s2ForIdade.data_nascimento || null,
              rg: s2ForIdade.rg || null,
              passaporte: s2ForIdade.passaporte || null,
              nacionalidade: s2ForIdade.is_brasileiro === 'sim' ? 'Brasileira' : (s2ForIdade.nacionalidade || null),
              // Formulários antigos não tinham a pergunta: sem resposta, conta como brasileiro.
              isBrasileiro: s2ForIdade.is_brasileiro !== 'nao',
              paisesResidencia: s2ForIdade.paises_residencia || null,
              ...nomeMaeParaConsulta(s2ForIdade, exAluno.nomeMae),
              cidade: s2ForIdade.cidade || null,
              estado: s2ForIdade.estado || null,
              pedidoAjudaPf: (formData.s10 as Record<string, string> | undefined)?.antecedentes_pf_ajuda === 'sim'
                ? ((formData.s10 as Record<string, string>).antecedentes_pf_ajuda_motivo || 'Sem detalhes.')
                : null,
            }}
            organizationId={app.organization_id}
            slug={slug}
            staffApplicationId={id}
            personId={app.person_id}
            readOnly={!canManageChecks}
          />
        </SectionCard>

        {orgDocuments.length > 0 && (
          <SectionCard id="documentos-assinaturas" title="Documentos e assinaturas">
            <DocumentosStatusList slug={slug} documents={orgDocuments} showReceipts={canManageChecks} />
            {canManageChecks && ['enviado', 'em_analise'].includes(app.status) && orgDocuments.some(d => d.status !== 'assinado') && (
              <IncompleteFormLinkCard
                title="Falta assinar"
                reason="O mesmo link da inscrição abre só os documentos que faltam. Copie e mande para a pessoa."
                onGenerateLink={reenviarLinkFormularioObreiro.bind(null, { slug, organizationId: app.organization_id, applicationId: id })}
              />
            )}
          </SectionCard>
        )}

        {/* Hospitalidade — solicitação pode ser feita a qualquer momento, bloqueia a aprovação final */}
        {showHospitalidade && (
          <SectionCard id="hospitalidade" title="Hospitalidade">
            <div className="space-y-3">
              {lodgingAnswer && !app.hospedagem_skip_reason && (
                <p className="text-sm text-gray-700">
                  <span className="font-medium">Resposta no formulário:</span> {lodgingAnswer}
                  {allFields.hospedagem_base === 'nao' && allFields.hospedagem_onde ? ` (${allFields.hospedagem_onde})` : ''}
                </p>
              )}
              {canRequestHospedagem && (
                <HospedagemSolicitacaoCard
                  slug={slug}
                  organizationId={app.organization_id}
                  ministryId={app.ministry_id}
                  staffApplicationId={id}
                  guestName={nomeCandidato}
                  status={hospRequest?.status ?? null}
                  requestedArrivalDate={defaultArrivalDate}
                  requestedDepartureDate={defaultDepartureDate}
                  requestNotes={hospRequest?.description ?? null}
                  resolutionNotes={hospRequest?.resolution_notes ?? null}
                />
              )}
              <HospedagemGate
                staffApplicationId={id}
                organizationId={app.organization_id}
                slug={slug}
                resolved={hospedagemResolved}
                skipReason={app.hospedagem_skip_reason}
                skippedByName={hospedagemSkippedByName}
                skippedAt={app.hospedagem_skipped_at}
                readOnly={!canManagePastorSkip}
              />
              {canHandoffHospedagem && (existingAllocation ? (
                <div className="rounded-lg bg-green-50 border border-green-200 px-3 py-2 text-sm text-green-800">
                  <p className="font-semibold">
                    Quarto já registrado: {existingAllocation.roomName}
                    {existingAllocation.bedLabel ? ` — ${existingAllocation.bedLabel}` : ''}
                  </p>
                  <p className="text-xs text-green-700 mt-0.5">
                    {new Date(existingAllocation.checkIn + 'T00:00:00').toLocaleDateString('pt-BR')} até{' '}
                    {new Date(existingAllocation.checkOut + 'T00:00:00').toLocaleDateString('pt-BR')}
                  </p>
                </div>
              ) : (
                <>
                  <p className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    A hospitalidade confirmou que há vaga, mas nenhum quarto/cama foi registrado no
                    sistema ainda — preencha abaixo para completar a alocação.
                  </p>
                  <HospedagemHandoffCard
                    slug={slug}
                    organizationId={app.organization_id}
                    ministryId={app.ministry_id}
                    staffApplicationId={id}
                    personId={app.person_id}
                    guestName={nomeCandidato}
                    rooms={rooms}
                    defaultCheckIn={defaultArrivalDate}
                    defaultCheckOut={defaultDepartureDate}
                  />
                </>
              ))}
            </div>
          </SectionCard>
        )}
      </main>
      </StickyPageHeader>
    </>
  )
}
