import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { getRolePreview } from '@/lib/role-preview'
import { canReviewStaffApplication } from '@/lib/auth/unit-access'
import { Pencil, KeyRound } from 'lucide-react'
import { PipelineStepper } from '@/components/inscricoes/PipelineStepper'
import { ContactButtons } from '@/components/inscricoes/ContactButtons'
import { stagesFromFlags } from '@/components/inscricoes/pipelineStages'
import { AvancarEtapaControl, AdvanceHistoryList } from '@/components/inscricoes/AvancarEtapaControl'
import { DocumentPreviewGrid } from '@/components/inscricoes/DocumentPreviewGrid'
import { IncompleteFormLinkCard } from '@/components/inscricoes/IncompleteFormLinkCard'
import { getStageAdvances, resolveAdvancerNames } from '@/lib/pipelineStageAdvance'
import BackgroundChecksSection from './BackgroundChecksSection'
import { PastorReferenceGate } from './PastorReferenceGate'
import { ResponsavelReferenceGate } from './ResponsavelReferenceGate'
import { HospedagemHandoffCard } from './HospedagemHandoffCard'
import { HospedagemSolicitacaoCard } from './HospedagemSolicitacaoCard'
import { HospedagemGate } from './HospedagemGate'
import { avancarEtapaObreiro, reenviarLinkFormularioObreiro, reenviarEmailFormularioObreiro, editarEmailInteresseObreiro, validarReadmissaoLider } from './actions'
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
import { SubmitButton } from '@/components/ui/SubmitButton'
import { CrossOrgHistoryCard } from '@/components/people/CrossOrgHistoryCard'
import { getStaffRequestsByIds, destinationLabels, OPINION_LABELS, OPINION_COLORS } from '@/lib/students/staffRequest'
import { loadCrossOrgForApplication } from '@/lib/people/crossOrgHistory'

type Props = { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ aprovar?: string }> }

function fmtDateBR(value: string) {
  return new Date(value.length === 10 ? `${value}T12:00:00` : value).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

type FormSection = { title: string; fields: { label: string; key: string; type?: 'textarea' | 'institution_schools' | 'languages' | 'warning' | 'date_anos' | 'children' }[] }

const SECTIONS: FormSection[] = [
  {
    title: 'E-mail',
    fields: [{ label: 'E-mail', key: 'email' }],
  },
  {
    title: 'Dados pessoais',
    fields: [
      { label: 'Nome completo', key: 'nome' },
      { label: 'Sexo', key: 'sexo' },
      { label: 'Nascimento', key: 'data_nascimento' },
      { label: 'Estado civil', key: 'estado_civil' },
      { label: 'Brasileiro(a)?', key: 'is_brasileiro' },
      { label: 'Nacionalidade', key: 'nacionalidade' },
      { label: 'Fluência em português', key: 'fluencia_portugues' },
      { label: 'Escolaridade', key: 'escolaridade' },
      { label: 'Profissão', key: 'profissao' },
      { label: 'Habilidades', key: 'habilidades', type: 'textarea' },
      { label: 'Especialização profissional', key: 'especializacao_profissional' },
      { label: 'Cursos e formações concluídos', key: 'escolas_instituicao', type: 'institution_schools' },
      { label: 'Idiomas', key: 'idiomas', type: 'languages' },
      { label: 'RG', key: 'rg' },
      { label: 'CPF', key: 'cpf' },
      { label: 'Passaporte', key: 'passaporte' },
      { label: 'CEP', key: 'cep' },
      { label: 'Endereço', key: 'endereco' },
      { label: 'Bairro', key: 'bairro' },
      { label: 'Cidade', key: 'cidade' },
      { label: 'Estado', key: 'estado' },
      { label: 'País', key: 'pais' },
      { label: 'Celular', key: 'celular' },
      { label: 'Instagram', key: 'instagram' },
      { label: 'Facebook', key: 'facebook' },
      { label: 'TikTok', key: 'tiktok' },
      { label: 'LinkedIn', key: 'linkedin' },
      { label: 'Emergência — Nome', key: 'emergencia_nome' },
      { label: 'Emergência — Parentesco', key: 'emergencia_parentesco' },
      { label: 'Emergência — Telefone', key: 'emergencia_telefone' },
      { label: 'Emergência — E-mail', key: 'emergencia_email' },
    ],
  },
  {
    title: 'Família',
    fields: [
      { label: 'Estado civil', key: 'estado_civil_atual' },
      { label: 'Nome do cônjuge', key: 'conjuge_nome' },
      { label: 'Nascimento do cônjuge', key: 'conjuge_nascimento' },
      { label: 'Data do casamento', key: 'data_casamento', type: 'date_anos' },
      { label: 'Não enviou a certidão de casamento — motivo', key: 'certidao_casamento_skip_reason', type: 'warning' },
      { label: 'Cônjuge virá para a base?', key: 'conjuge_vira' },
      { label: 'Tem filhos?', key: 'tem_filhos' },
      { label: 'Filhos', key: 'filhos_dados', type: 'children' },
      { label: 'Filhos virão?', key: 'filhos_virao' },
      { label: 'Filhos moram com a pessoa?', key: 'filhos_moram_com_voce' },
    ],
  },
  {
    title: 'Igreja e vida espiritual',
    fields: [
      { label: 'Igreja', key: 'igreja_nome' },
      { label: 'Cidade da igreja', key: 'igreja_cidade' },
      { label: 'Tempo na igreja', key: 'tempo_igreja' },
      { label: 'Membro oficial?', key: 'membro_oficial' },
      { label: 'Participa de ministério?', key: 'tem_ministerio' },
      { label: 'Qual ministério', key: 'ministerio_qual' },
      { label: 'Tem liderança?', key: 'tem_lideranca' },
      { label: 'Cargo de liderança', key: 'lideranca_cargo' },
      { label: 'Nome do pastor', key: 'pastor_nome' },
      { label: 'Cargo do pastor', key: 'pastor_cargo' },
      { label: 'E-mail do pastor', key: 'pastor_email' },
      { label: 'Telefone do pastor', key: 'pastor_telefone' },
      { label: 'Conversou com o pastor?', key: 'conversou_pastor' },
      { label: 'Pastor concorda?', key: 'pastor_concorda' },
      { label: 'Igreja está ciente?', key: 'igreja_ciente' },
    ],
  },
  {
    title: 'Experiência recente',
    fields: [
      { label: 'Experiência mais recente', key: 'experiencia_recente_tipo' },
      { label: 'Nome da escola', key: 'escola_nome' },
      { label: 'Período/turma', key: 'escola_periodo' },
      { label: 'Líder da escola', key: 'escola_lider_nome' },
      { label: 'E-mail do líder da escola', key: 'escola_lider_email' },
      { label: 'Telefone do líder da escola', key: 'escola_lider_tel' },
      { label: 'Descrição da experiência missionária', key: 'missao_descricao', type: 'textarea' },
      { label: 'Organização/base', key: 'missao_organizacao' },
      { label: 'Duração', key: 'missao_duracao' },
      { label: 'Líder responsável (missão)', key: 'missao_lider_nome' },
      { label: 'E-mail do líder (missão)', key: 'missao_lider_email' },
      { label: 'Telefone do líder (missão)', key: 'missao_lider_tel' },
      { label: 'Conhece alguém na base?', key: 'conhece_alguem' },
      { label: 'Tipo de vínculo', key: 'vinculo_tipo' },
      { label: 'Nome da pessoa', key: 'vinculo_nome' },
      { label: 'Descrição do vínculo', key: 'vinculo_descricao', type: 'textarea' },
    ],
  },
  {
    title: 'Servir na base',
    fields: [
      { label: 'Modalidade de serviço', key: 'modalidade_servico' },
      { label: 'Tempo pretendido', key: 'tempo_servico' },
      { label: 'Data prevista de chegada', key: 'data_chegada' },
      { label: 'Ministério escolhido', key: 'ministerio_escolhido' },
      { label: 'Motivação', key: 'motivacao', type: 'textarea' },
    ],
  },
  {
    title: 'Saúde',
    fields: [
      { label: 'Problema de saúde?', key: 'problema_saude' },
      { label: 'Descrição', key: 'problema_saude_descricao', type: 'textarea' },
      { label: 'Limitação física?', key: 'limitacao_fisica' },
      { label: 'Descrição', key: 'limitacao_fisica_descricao', type: 'textarea' },
      { label: 'Remédio controlado?', key: 'remedio_controlado' },
      { label: 'Descrição', key: 'remedio_controlado_descricao', type: 'textarea' },
      { label: 'Alergia?', key: 'tem_alergia' },
      { label: 'Descrição', key: 'alergia_descricao', type: 'textarea' },
    ],
  },
  {
    title: 'Questões jurídicas',
    fields: [
      { label: 'Pendência judicial?', key: 'pendencia_judicial' },
      { label: 'Descrição', key: 'pendencia_judicial_descricao', type: 'textarea' },
    ],
  },
  {
    title: 'Finanças',
    fields: [
      { label: 'Tem apoio financeiro?', key: 'tem_apoio_financeiro' },
      { label: 'Descrição dos apoios', key: 'apoio_financeiro_descricao', type: 'textarea' },
      { label: 'Situação financeira', key: 'situacao_financeira', type: 'textarea' },
      { label: 'Possui dívidas?', key: 'tem_dividas' },
    ],
  },
]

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

function capitalizeFirst(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

// As respostas de referência (pastor/liderança/amigo/responsável) são
// despejadas direto das chaves do form_data — sem prefixo do tipo de
// referência nem maiúscula inicial fica ilegível ("pastor nome", "carater").
// Pra chaves cujo nome bruto não deixa claro o que a pergunta pedia (ex.:
// "autoridade"), um título mais descritivo é usado em vez de só capitalizar.
const REF_FIELD_PREFIXES = ['pastor_', 'lideranca_', 'amigo_', 'responsavel_']

const REF_FIELD_LABELS: Record<string, string> = {
  nome: 'Nome',
  cargo: 'Cargo / função',
  igreja: 'Igreja / ministério / base',
  cidade: 'Cidade da igreja / ministério / base',
  email: 'E-mail',
  ref_nome: 'Nome',
  ref_email: 'E-mail',
  nome_confirma: 'Nome do responsável',
  funcao: 'Cargo/função durante o período',
  periodo: 'Período em que acompanhou',
  tempo_conhece: 'Há quanto tempo conhece o(a) candidato(a)',
  como_conheceu: 'Como se conheceram',
  crista: 'É cristão(ã)?',
  parentesco: 'Parentesco',
  carater: 'Caráter e maturidade',
  responsabilidade: 'Responsabilidade e comprometimento',
  autoridade: 'Resposta a autoridade e correção',
  pontos_fortes: 'Pontos fortes',
  areas_crescimento: 'Áreas de crescimento',
  areas_atencao: 'Dificuldade relacional, emocional ou de conduta',
  sob_pressao: 'Comportamento sob pressão ou conflito',
  relacionamentos: 'Relacionamento com outras pessoas',
  dificuldades: 'Conhece alguma dificuldade relacional, emocional ou de caráter?',
  dificuldades_detalhe: 'Descrição da dificuldade',
  conduta_menores: 'Conhece alguma conduta inadequada envolvendo crianças/adolescentes?',
  conduta_menores_detalhe: 'Detalhes da preocupação',
  recomenda: 'Recomenda o(a) candidato(a)?',
  apoia: 'Libera e dá a bênção para participar?',
  observacoes: 'Observações adicionais',
}

function formatRefFieldLabel(key: string): string {
  const prefix = REF_FIELD_PREFIXES.find(p => key.startsWith(p))
  const stripped = prefix ? key.slice(prefix.length) : key
  return REF_FIELD_LABELS[stripped] ?? capitalizeFirst(stripped.replace(/_/g, ' '))
}

// Ordem das perguntas tal como aparecem no formulário de referência
// (FormularioReferencia.tsx) — Object.entries(form_data) segue a ordem de
// inserção do JSON salvo, que não bate com a ordem visual do formulário.
const REF_FIELD_ORDER = {
  pastor: ['pastor_nome', 'pastor_cargo', 'pastor_igreja', 'pastor_cidade', 'tempo_conhece', 'pastor_email', 'pastor_telefone', 'carater', 'responsabilidade', 'autoridade', 'dificuldades', 'dificuldades_detalhe', 'recomenda', 'observacoes', 'apoia', 'conduta_menores', 'conduta_menores_detalhe'],
  lideranca: ['lideranca_funcao', 'lideranca_periodo', 'carater', 'pontos_fortes', 'areas_atencao', 'recomenda', 'observacoes', 'conduta_menores', 'conduta_menores_detalhe'],
  amigo: ['ref_nome', 'como_conheceu', 'tempo_conhece', 'crista', 'ref_email', 'ref_telefone', 'carater', 'pontos_fortes', 'areas_crescimento', 'sob_pressao', 'relacionamentos', 'recomenda', 'observacoes', 'conduta_menores', 'conduta_menores_detalhe'],
  responsavel: ['responsavel_nome_confirma', 'parentesco', 'observacoes'],
} as const

const REF_FIELD_SKIP = new Set(['decl_verdadeiro', 'decl_autorizacao', 'pastor_telefone_country', 'ref_telefone_country', 'resolvido_manualmente', 'resolvido_por', 'resolvido_em'])

function orderedRefEntries(data: Record<string, unknown>, order: readonly string[]): [string, unknown][] {
  const seen = new Set<string>()
  const ordered: [string, unknown][] = []
  for (const key of order) {
    if (key in data) { ordered.push([key, data[key]]); seen.add(key) }
  }
  for (const [key, value] of Object.entries(data)) {
    if (!seen.has(key) && !REF_FIELD_SKIP.has(key)) ordered.push([key, value])
  }
  return ordered
}

function formatRefFieldValue(value: string): string {
  return capitalizeFirst(value)
}

function FieldRow({ label, value, type }: { label: string; value: unknown; type?: 'textarea' | 'institution_schools' | 'languages' | 'warning' | 'date_anos' | 'children' }) {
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
            const nascimento = r.data_nascimento ? new Date(r.data_nascimento + 'T00:00:00').toLocaleDateString('pt-BR') : ''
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
    supabase.from('organizations').select('id').eq('slug', slug).single(),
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

  const { data: app } = await sb
    .from('staff_applications')
    .select(`
      id, status, form_data, applied_at,
      organization_id, school_id, ministry_id, person_id, interest_form_id,
      pastor_reference_skip_reason, pastor_reference_skipped_by, pastor_reference_skipped_at,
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
    [skippedByName, editedByName, hospedagemSkippedByName],
    studentReq,
    readm,
    documentEntries,
    { data: refs },
    leaderMinistryId,
    { data: hospRequest },
    { data: backgroundChecks },
    stageAdvances,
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
      if (!canManageChecks || !app.person_id) return { wasStudentBefore: false, summary: null as PersonFinanceSummary | null }
      const [{ data: priorStudentProfile }, summary] = await Promise.all([
        sb.from('student_profiles').select('id').eq('person_id', app.person_id).limit(1).maybeSingle(),
        getPersonFinanceSummary(app.organization_id, app.person_id),
      ])
      return { wasStudentBefore: !!priorStudentProfile, summary }
    })(),
    Promise.all([
      userDisplayName(app.pastor_reference_skipped_by),
      userDisplayName(app.edited_by),
      userDisplayName(app.hospedagem_skipped_by),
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
        .filter(([, doc]) => !!doc?.path)
        .map(async ([key, doc]) => {
          const { data } = await sb.storage.from('staff-application-documents').createSignedUrl(doc.path!, 60 * 60)
          return { key, label: DOCUMENT_LABELS[key] ?? key, doc, url: data?.signedUrl ?? null }
        })
    ),
    sb.from('reference_forms')
      .select('type, status, form_data')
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
      .select('id, check_type, country, status, issued_at, expires_at, notes, flagged_concern')
      .eq('staff_application_id', id)
      .order('created_at', { ascending: true }),
    getStageAdvances(sb, 'obreiro', id),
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
  const candidateArrivalDate = allFields.data_chegada || null
  const defaultArrivalDate = hospRequest?.requested_arrival_date ?? candidateArrivalDate
  const defaultDepartureDate = hospRequest?.requested_departure_date ?? null

  const advancerNames = await resolveAdvancerNames(sb, stageAdvances)
  const advancedLabels = new Set(stageAdvances.map(a => a.to_stage))
  const STAGE_LABELS = ['Pré-inscrição', 'Formulário enviado', 'Recomendação do pastor', 'Verificação de antecedentes', 'Hospedagem', 'Aprovado']
  const naturalFlags = [
    true,
    Object.keys(formData).length > 1,
    pastorRef?.status === 'enviado' || !!app.pastor_reference_skip_reason,
    backgroundChecks !== null && backgroundChecks.length > 0 && !backgroundChecks.some(c => ['pendente', 'solicitado', 'em_analise'].includes(c.status)),
    hospedagemResolved || !!app.hospedagem_skip_reason,
    app.status === 'aprovado',
  ]
  const stages = stagesFromFlags(STAGE_LABELS, naturalFlags.map((f, i) => f || advancedLabels.has(STAGE_LABELS[i])))
  const currentStageLabel = stages.find(s => s.status === 'current')?.label ?? null

  const visibleSections = SECTIONS.map((section, sIdx) => ({ section, sIdx, sKey: `s${sIdx + 1}` })).filter(({ section, sIdx, sKey }) => {
    const sData = sectionData[sKey] ?? {}
    return sIdx === 0 || section.fields.some(f => {
      const v = sData[f.key] ?? allFields[f.key]
      return typeof v === 'string' && v.trim()
    })
  })
  // Pastor pendente (mesmo nunca solicitado) também mostra a seção: é lá que o DH registra o "pular etapa".
  const pastorPendente = pastorRef?.status !== 'enviado' && !app.pastor_reference_skip_reason && !['aprovado', 'reprovado', 'cancelado', 'excluido'].includes(app.status)
  const showReferencias = !!(pastorRef || amigoRef || liderancaRef || app.pastor_reference_skip_reason || responsavelRef || isMinorCandidate || pastorPendente)
  const showHospitalidade = !!(canRequestHospedagem || app.hospedagem_skip_reason)
  const showExAlunoFinance = !!(wasStudentBefore && exAlunoFinanceSummary)
  const isFinal = ['aprovado', 'reprovado', 'cancelado', 'excluido'].includes(app.status)
  const pendencias = isFinal ? [] : computeObreiroPendencias({
    pastorStatus: pastorRef?.status,
    pastorSkipped: !!app.pastor_reference_skip_reason,
    isMinor: isMinorCandidate,
    responsavelStatus: responsavelRef?.status,
    checks: backgroundChecks ?? [],
    hospStatus: hospRequest?.status,
    hospSkipped: !!app.hospedagem_skip_reason,
    leaderValidationMissing: !!readmissao && !app.leader_accepted_at,
  }).map(p => ({ ...p, prefill: stageAdvances.find(a => a.to_stage === p.stage)?.reason }))
  const alertSections = new Set(pendencias.map(p => p.sectionId))
  const sectionNavBase: SectionNavItem[] = [
    ...(readmissao ? [{ id: 'readmissao', label: 'Readmissão' }] : []),
    ...(studentRequest ? [{ id: 'pedido-aluno', label: 'Pedido do aluno' }] : []),
    ...(showExAlunoFinance ? [{ id: 'financeiro-ex-aluno', label: 'Financeiro (ex-aluno)' }] : []),
    ...visibleSections.map(({ section, sKey }) => ({ id: `sec-${sKey}`, label: section.title })),
    ...(documentEntries.length > 0 ? [{ id: 'documentos', label: 'Documentos' }] : []),
    ...(showReferencias ? [{ id: 'referencias', label: 'Referências' }] : []),
    { id: 'antecedentes', label: 'Antecedentes' },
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
      <ScrollToHash />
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
            <Link
              href={`/${slug}/inscricoes/formulario-obreiro/${id}/editar`}
              className="inline-flex items-center gap-2 px-4 py-2 bg-white text-amber-700 font-semibold text-sm rounded-xl border border-amber-200 hover:bg-amber-50 transition-colors"
            >
              <Pencil className="size-3.5 inline -mt-0.5" /> Preencher / editar formulário
            </Link>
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
              reason="O formulário ainda não foi enviado — a pessoa parou em algum ponto do preenchimento."
              onGenerateLink={reenviarLinkFormularioObreiro.bind(null, { slug, organizationId, applicationId: id })}
              email={preform?.email}
              onResendEmail={preform?.email ? handleResendEmail : undefined}
              onEditEmail={preform?.id ? handleEditEmail : undefined}
            />
          )
        })()}

        {visibleSections.map(({ section, sKey }) => {
          const sData = sectionData[sKey] ?? {}
          return (
            <SectionCard key={sKey} id={`sec-${sKey}`} title={section.title}>
              {section.fields.map(f => (
                <FieldRow key={f.key} label={f.label}
                  value={f.key === 'ministerio_escolhido' ? (ministry?.name ?? sData[f.key]) : (sData[f.key] ?? allFields[f.key])}
                  type={f.type} />
              ))}
            </SectionCard>
          )
        })}

        {documentEntries.length > 0 && (
          <SectionCard id="documentos" title="Documentos enviados">
            <div className="pt-3">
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
                {pastorRef?.status === 'enviado' ? 'Enviado' : 'Pendente'}
              </span>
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
              <PastorReferenceGate
                staffApplicationId={id}
                organizationId={app.organization_id}
                slug={slug}
                status={pastorRef?.status === 'enviado' ? 'enviado' : 'pendente'}
                skipReason={app.pastor_reference_skip_reason}
                skippedByName={skippedByName}
                skippedAt={app.pastor_reference_skipped_at}
                readOnly={!canManagePastorSkip}
              />
            </div>
            {liderancaRef && (
              <div className="py-2 border-t border-gray-50">
                <p className="text-xs font-semibold text-gray-500 mb-1">Liderança da experiência recente (escola/missão)</p>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${liderancaRef.status === 'enviado' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                  {liderancaRef.status === 'enviado' ? 'Enviado' : 'Pendente'}
                </span>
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
            {amigoRef && (
              <div className="py-2 border-t border-gray-50">
                <p className="text-xs font-semibold text-gray-500 mb-1">Amigo</p>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${amigoRef.status === 'enviado' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                  {amigoRef.status === 'enviado' ? 'Enviado' : 'Pendente'}
                </span>
                {amigoRef.status === 'enviado' && amigoRef.form_data && (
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
            checks={backgroundChecks ?? []}
            organizationId={app.organization_id}
            slug={slug}
            staffApplicationId={id}
            personId={app.person_id}
            readOnly={!canManageChecks}
          />
        </SectionCard>

        {/* Hospitalidade — solicitação pode ser feita a qualquer momento, bloqueia a aprovação final */}
        {showHospitalidade && (
          <SectionCard id="hospitalidade" title="Hospitalidade">
            <div className="space-y-3">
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
