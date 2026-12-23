import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { getRolePreview } from '@/lib/role-preview'
import { canAccessSchool, canLeadSchool } from '@/lib/auth/unit-access'
import { EventTicketPanel } from './EventTicketPanel'
import { OfferSpotButton, UnlinkFamilyButton } from './EventFamilyActions'
import { ticketPageUrl } from '@/lib/events/tickets'
import { ReferenceModal } from './ReferenceModal'
import { IncompleteFormLinkCard } from '@/components/inscricoes/IncompleteFormLinkCard'
import { DocumentPreviewGrid } from '@/components/inscricoes/DocumentPreviewGrid'
import { Pencil, FileText, ReceiptText } from 'lucide-react'
import { PipelineStepper } from '@/components/inscricoes/PipelineStepper'
import { ContactButtons } from '@/components/inscricoes/ContactButtons'
import { CrossOrgHistoryCard } from '@/components/people/CrossOrgHistoryCard'
import { loadCrossOrgForApplication } from '@/lib/people/crossOrgHistory'
import { stagesFromFlags } from '@/components/inscricoes/pipelineStages'
import { AvancarEtapaControl, AdvanceHistoryList } from '@/components/inscricoes/AvancarEtapaControl'
import { getStageAdvances, resolveAdvancerNames } from '@/lib/pipelineStageAdvance'
import { avancarEtapaAluno, reenviarLinkFormulario } from './actions'
import { resolveFormConfig, type FormConfig } from '@/lib/school/formConfig'
import { formatBRL } from '@/lib/school/lodgingPrice'
import { eventMembers, readEventData, type EventFormData } from '@/lib/school/eventForm'
import { RefreshOnFocus } from '@/components/ui/RefreshOnFocus'

type Props = { params: Promise<{ slug: string; id: string }> }

// hideEmpty: campo que só existe em alguns formulários (ex: hospedagem de
// evento) — vazio, não aparece, em vez de "não informado" em toda inscrição
// de escola. valueLabels: troca o valor gravado por um rótulo legível.
type FormSection = { title: string; fields: { label: string; key: string; type?: 'textarea' | 'radio' | 'date_anos' | 'children' | 'historico_lista'; hideEmpty?: boolean; valueLabels?: Record<string, string> }[] }

const SECTIONS: FormSection[] = [
  {
    title: 'Identificação inicial',
    fields: [{ label: 'Nome completo', key: 'nome' }],
  },
  {
    title: 'Escola de interesse',
    fields: [
      { label: 'Escola', key: 'escola' },
      { label: 'Turma', key: 'turma' },
      { label: 'Como conheceu', key: 'como_conheceu' },
      { label: 'Como conheceu a organização', key: 'como_conheceu_jocum' },
      { label: 'Conversou com alguém da escola?', key: 'conversou_equipe' },
      { label: 'Com quem conversou', key: 'conversou_com_quem' },
      { label: 'Motivação', key: 'motivacao', type: 'textarea' },
      { label: 'Categoria de hospedagem', key: 'categoria_hospedagem', hideEmpty: true,
        valueLabels: { masculina: 'Masculina', feminina: 'Feminina', casal: 'Casal sem filhos (2 pessoas)' } },
      { label: 'Data de chegada', key: 'data_chegada' },
      { label: 'Horário de chegada', key: 'horario_chegada' },
      { label: 'Data de saída', key: 'data_saida' },
      { label: 'Horário de saída', key: 'horario_saida' },
      { label: 'De qual base vem', key: 'base_origem', hideEmpty: true },
      { label: 'Meio de transporte', key: 'meio_transporte', hideEmpty: true },
      { label: 'Necessidades especiais de acomodação', key: 'necessidades_acomodacao', type: 'textarea', hideEmpty: true },
    ],
  },
  {
    title: 'Informações pessoais',
    fields: [
      { label: 'Sexo', key: 'sexo' },
      { label: 'Nascimento', key: 'data_nascimento' },
      { label: 'Estado civil', key: 'estado_civil' },
      { label: 'Nome do cônjuge', key: 'conjuge_nome', hideEmpty: true },
      { label: 'Cônjuge participa do evento?', key: 'conjuge_participa_evento', hideEmpty: true,
        valueLabels: { sim: 'Sim — vira participante na aprovação', nao: 'Não — só se hospeda junto' } },
      { label: 'Nascimento do cônjuge', key: 'conjuge_data_nascimento', hideEmpty: true },
      { label: 'E-mail do cônjuge', key: 'conjuge_email', hideEmpty: true },
      { label: 'Celular do cônjuge', key: 'conjuge_celular', hideEmpty: true },
      { label: 'Brasileiro(a)?', key: 'is_brasileiro' },
      { label: 'Nacionalidade', key: 'nacionalidade' },
      { label: 'Fluência em português', key: 'fluencia_portugues' },
      { label: 'Idioma de comunicação preferido', key: 'idioma_preferencia_comunicacao' },
      { label: 'Formação', key: 'formacao' },
      { label: 'Estudando atualmente?', key: 'estudando' },
      { label: 'Curso atual', key: 'curso_atual' },
      { label: 'Profissão', key: 'profissao' },
      { label: 'Trabalha atualmente?', key: 'trabalha' },
      { label: 'Experiências', key: 'experiencias', type: 'textarea' },
      { label: 'Habilidades', key: 'habilidades', type: 'textarea' },
      { label: 'Português', key: 'idioma_português' },
      { label: 'Inglês', key: 'idioma_inglês' },
      { label: 'Espanhol', key: 'idioma_espanhol' },
      { label: 'Outro idioma', key: 'outro_idioma' },
      { label: 'RG', key: 'rg' },
      { label: 'CPF', key: 'cpf' },
      { label: 'Passaporte', key: 'passaporte' },
      { label: 'Serviço militar', key: 'servico_militar' },
      { label: 'CEP', key: 'cep' },
      { label: 'Endereço', key: 'endereco' },
      { label: 'Bairro', key: 'bairro' },
      { label: 'Cidade', key: 'cidade' },
      { label: 'Estado', key: 'estado' },
      { label: 'País', key: 'pais' },
      { label: 'Celular', key: 'celular' },
      { label: 'E-mail', key: 'email' },
      { label: 'Instagram', key: 'instagram' },
      { label: 'Facebook', key: 'facebook' },
      { label: 'LinkedIn', key: 'linkedin' },
      { label: 'Outros links', key: 'outros_links' },
      { label: 'Emergência — Nome', key: 'emergencia_nome' },
      { label: 'Emergência — Parentesco', key: 'emergencia_parentesco' },
      { label: 'Emergência — Telefone', key: 'emergencia_telefone' },
      { label: 'Emergência — E-mail', key: 'emergencia_email' },
      { label: 'Emergência — Cidade', key: 'emergencia_cidade' },
    ],
  },
  {
    title: 'Histórico pessoal',
    fields: [
      { label: 'Sobre você', key: 'sobre_voce', type: 'textarea' },
      { label: 'Processo de decisão', key: 'processo_decisao', type: 'textarea' },
      { label: 'Expectativas', key: 'expectativas', type: 'textarea' },
      { label: 'Motivações', key: 'motivacoes', type: 'textarea' },
      { label: 'Responsabilidades', key: 'responsabilidades', type: 'textarea' },
    ],
  },
  {
    title: 'Informações familiares',
    fields: [
      { label: 'Nome do pai', key: 'nome_pai' },
      { label: 'Nome da mãe', key: 'nome_mae' },
      { label: 'Pais cristãos?', key: 'pais_cristaos' },
      { label: 'Família apoia?', key: 'familia_apoia' },
      { label: 'Situação familiar', key: 'situacao_familiar', type: 'textarea' },
      { label: 'Estado civil atual', key: 'estado_civil_atual' },
      { label: 'Nome/idade do cônjuge', key: 'conjuge_nome_idade' },
      { label: 'Data do casamento', key: 'data_casamento', type: 'date_anos' },
      { label: 'Cônjuge apoia?', key: 'conjuge_apoia' },
      { label: 'Cônjuge participará?', key: 'conjuge_participa' },
      { label: 'Tempo comprometido(a)', key: 'tempo_compromisso' },
      { label: 'Parceiro(a) apoia?', key: 'compromisso_apoia' },
      { label: 'Situação relacional', key: 'situacao_relacional', type: 'textarea' },
      { label: 'Tem filhos?', key: 'tem_filhos' },
      { label: 'Filhos', key: 'filhos_dados', type: 'children' },
      { label: 'Filhos virão?', key: 'filhos_virao' },
      { label: 'Com quem os filhos ficarão', key: 'filhos_ficam_com' },
    ],
  },
  {
    title: 'Igreja e ministério',
    fields: [
      { label: 'Igreja', key: 'igreja_nome' },
      { label: 'Cidade da igreja', key: 'igreja_cidade' },
      { label: 'Tempo na igreja', key: 'tempo_igreja' },
      { label: 'Membro oficial?', key: 'membro_oficial' },
      { label: 'Participa de ministério?', key: 'tem_ministerio' },
      { label: 'Qual ministério', key: 'ministerio_qual' },
      { label: 'Tempo no ministério', key: 'ministerio_tempo' },
      { label: 'Tem liderança?', key: 'tem_lideranca' },
      { label: 'Cargo de liderança', key: 'lideranca_cargo' },
      { label: 'Responsabilidades na igreja', key: 'responsabilidades_igreja', type: 'textarea' },
      { label: 'Conversou com o pastor?', key: 'conversou_pastor' },
      { label: 'Pastor concorda?', key: 'pastor_concorda' },
      { label: 'Nome do pastor', key: 'pastor_nome' },
      { label: 'Cargo do pastor', key: 'pastor_cargo' },
      { label: 'E-mail do pastor', key: 'pastor_email' },
      { label: 'Telefone do pastor', key: 'pastor_telefone' },
    ],
  },
  {
    title: 'Referência de um Amigo',
    fields: [
      { label: 'Nome', key: 'ref_nome' },
      { label: 'Como se conheceram', key: 'ref_relacionamento' },
      { label: 'Tempo de amizade', key: 'ref_tempo' },
      { label: 'É cristã?', key: 'ref_crista' },
      { label: 'E-mail', key: 'ref_email' },
      { label: 'Telefone', key: 'ref_telefone' },
    ],
  },
  {
    title: 'Histórico com organizações',
    fields: [
      { label: 'Participou de escola/projeto?', key: 'teve_historico' },
      { label: 'Experiências anteriores', key: 'hist_lista', type: 'historico_lista' },
      { label: 'Qual escola/projeto', key: 'hist_qual' },
      { label: 'Organização/base', key: 'hist_org' },
      { label: 'Duração', key: 'hist_duracao' },
      { label: 'Quando', key: 'hist_quando' },
      { label: 'Líder responsável', key: 'hist_lider_nome' },
      { label: 'E-mail do líder', key: 'hist_lider_email' },
      { label: 'Telefone do líder', key: 'hist_lider_tel' },
    ],
  },
  {
    title: 'Espiritual e emocional',
    fields: [
      { label: 'Tempo convertido(a)', key: 'tempo_convertido' },
      { label: 'Experiência de conversão', key: 'conversao', type: 'textarea' },
      { label: 'Vida com Deus atualmente', key: 'vida_deus', type: 'textarea' },
      { label: 'Rotina devocional', key: 'devocional', type: 'textarea' },
      { label: 'Crescimento espiritual', key: 'crescimento_espiritual', type: 'textarea' },
      { label: 'Chamado missionário?', key: 'chamado' },
      { label: 'Descrição do chamado', key: 'chamado_descricao', type: 'textarea' },
      { label: 'Visão de missões', key: 'visao_missoes', type: 'textarea' },
      { label: 'Acompanhamento psicológico?', key: 'psicologico' },
      { label: 'Diagnóstico/situação emocional', key: 'diagnostico_emocional', type: 'textarea' },
      { label: 'Aberto a acomp. pastoral?', key: 'acompanhamento_pastoral' },
      { label: 'Casa de recuperação?', key: 'recuperacao' },
      { label: 'Detalhes da recuperação', key: 'recuperacao_detalhes' },
      { label: 'Condição atual (recuperação)', key: 'recuperacao_hoje', type: 'textarea' },
    ],
  },
  {
    title: 'Saúde física',
    fields: [
      { label: 'Problemas de saúde', key: 'saude_geral', type: 'textarea' },
      { label: 'Alergias', key: 'alergias' },
      { label: 'Restrição alimentar', key: 'restricao_alimentar' },
      { label: 'Limitação física', key: 'limitacao_fisica' },
      { label: 'Cirurgias', key: 'cirurgias' },
      { label: 'Usa medicamento contínuo?', key: 'usa_medicamento' },
      { label: 'Medicamento', key: 'med_nome' },
      { label: 'Motivo/diagnóstico', key: 'med_motivo' },
      { label: 'Dosagem', key: 'med_dosagem' },
      { label: 'Possui receita?', key: 'med_receita' },
      { label: 'Plano de saúde?', key: 'plano_saude' },
      { label: 'Qual plano', key: 'plano_saude_qual' },
      { label: 'Orientações de emergência médica', key: 'emergencia_medica', type: 'textarea' },
    ],
  },
  {
    title: 'Questões legais',
    fields: [
      { label: 'Antecedente criminal?', key: 'antecedente' },
      { label: 'Descrição do antecedente', key: 'antecedente_descricao', type: 'textarea' },
      { label: 'Pendência jurídica?', key: 'pendencia_juridica' },
      { label: 'Restrição legal?', key: 'restricao_legal' },
    ],
  },
  {
    title: 'Financeiro',
    fields: [
      { label: 'Tipo de apoio', key: 'apoio_tipo' },
      { label: 'Igreja ajudará?', key: 'ajuda_igreja' },
      { label: 'Consegue pagar tudo?', key: 'pagar_tudo' },
      { label: 'Levantará mantenedores?', key: 'mantenedores' },
      { label: 'Situação financeira', key: 'situacao_financeira', type: 'textarea' },
      { label: 'Possui dívidas?', key: 'dividas' },
    ],
  },
]

const AUTOAVAL_AREAS = [
  'Liderança', 'Obediência', 'Vida devocional', 'Facilidade de aprender', 'Maturidade pessoal',
  'Trabalho em equipe', 'Habilidade para falar em público', 'Comunicação', 'Organização',
  'Pontualidade', 'Flexibilidade', 'Relacionamento com autoridade',
  'Resolução de conflitos', 'Capacidade de lidar com pressão', 'Comportamento em situações difíceis',
]

const AVAL_COLORS: Record<string, string> = {
  otimo: 'bg-green-100 text-green-800',
  bom: 'bg-blue-100 text-blue-800',
  regular: 'bg-yellow-100 text-yellow-800',
  melhorar: 'bg-red-100 text-red-800',
}
const AVAL_LABELS: Record<string, string> = {
  otimo: 'Ótimo', bom: 'Bom', regular: 'Regular', melhorar: 'Melhorar',
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group bg-white rounded-xl border border-gray-200" open>
      <summary className="flex items-center justify-between px-5 py-4 cursor-pointer select-none list-none hover:bg-gray-50 sticky top-16 z-[5] bg-white rounded-t-xl group-open:border-b group-open:border-gray-100">
        <h3 className="font-semibold text-gray-900 text-sm">{title}</h3>
        <span className="text-gray-400 text-xs transition-transform group-open:rotate-180">▼</span>
      </summary>
      <div className="px-5 pb-5">
        {children}
      </div>
    </details>
  )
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

type HistoricoOrgRow = {
  qual: string; org: string; duracao: string; quando: string
  lider_nome: string; lider_email: string; lider_tel: string
}

function parseHistoricoLista(value: unknown): HistoricoOrgRow[] {
  if (typeof value !== 'string' || !value.trim()) return []
  try {
    const parsed = JSON.parse(value)
    if (Array.isArray(parsed)) {
      return parsed
        .map((r: unknown) => {
          const row = (r ?? {}) as Partial<HistoricoOrgRow>
          return {
            qual: row.qual ?? '', org: row.org ?? '', duracao: row.duracao ?? '', quando: row.quando ?? '',
            lider_nome: row.lider_nome ?? '', lider_email: row.lider_email ?? '', lider_tel: row.lider_tel ?? '',
          }
        })
        .filter(r => r.qual.trim())
    }
  } catch { /* inscrição no formato antigo (campos flat), sem hist_lista — nada a mostrar aqui */ }
  return []
}

function FieldRow({ label, value, type }: { label: string; value: unknown; type?: 'textarea' | 'radio' | 'date_anos' | 'children' | 'historico_lista' }) {
  if (type === 'date_anos') {
    const str = typeof value === 'string' ? value.trim() : ''
    if (!str) return <EmptyFieldRow label={label} />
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
    if (!rows.length) return <EmptyFieldRow label={label} />
    return (
      <div className="col-span-full py-2.5 border-b border-gray-50 last:border-0">
        <p className="text-xs font-medium text-gray-400 mb-0.5">{label} <span className="text-indigo-700 font-semibold">({rows.length})</span></p>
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
  if (type === 'historico_lista') {
    const rows = parseHistoricoLista(value)
    if (!rows.length) return <EmptyFieldRow label={label} />
    return (
      <div className="col-span-full py-2.5 border-b border-gray-50 last:border-0">
        <p className="text-xs font-medium text-gray-400 mb-0.5">{label} <span className="text-indigo-700 font-semibold">({rows.length})</span></p>
        <div className="text-sm text-gray-800 space-y-2">
          {rows.map((r, i) => {
            const detalhes = [r.org, r.duracao, r.quando].filter(Boolean).join(' · ')
            const lider = [r.lider_nome, r.lider_email, r.lider_tel].filter(Boolean).join(' · ')
            return (
              <div key={i}>
                <p>{r.qual}{detalhes ? ` — ${detalhes}` : ''}</p>
                {lider && <p className="text-xs text-gray-500">Líder: {lider}</p>}
              </div>
            )
          })}
        </div>
      </div>
    )
  }
  const str = typeof value === 'string' ? value.trim() : ''
  if (!str) return <EmptyFieldRow label={label} />
  return (
    <div className={`py-2.5 border-b border-gray-50 last:border-0 ${type === 'textarea' ? 'col-span-full' : ''}`}>
      <p className="text-xs font-medium text-gray-400 mb-0.5">{label}</p>
      {type === 'textarea'
        ? <p className="text-sm text-gray-800 whitespace-pre-wrap leading-relaxed">{str}</p>
        : <p className="text-sm text-gray-800">{str}</p>
      }
    </div>
  )
}

function EmptyFieldRow({ label }: { label: string }) {
  return (
    <div className="py-2.5 border-b border-gray-50 last:border-0">
      <p className="text-xs font-medium text-gray-400 mb-0.5">{label}</p>
      <p className="text-sm text-gray-400">— não informado —</p>
    </div>
  )
}


export default async function FormularioViewerPage({ params }: Props) {
  const { slug, id } = await params

  const supabase = await createClient()
  const sb = createAdminClient()

  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('organizations').select('id').eq('slug', slug).single(),
  ])
  if (!user) notFound()
  if (!org) notFound()

  const { data: orgUsers } = await supabase
    .from('organization_users')
    .select('organization_id, roles(name)')
    .eq('user_id', user.id)
    .eq('active', true)
  const memberships = (orgUsers ?? []) as unknown as Array<{ organization_id: string | null; roles: { name: string } | null }>
  const superadminRow = memberships.find(r => r.roles?.name === 'superadmin')
  const currentOrgRow = memberships.find(r => r.organization_id === org.id)
  const realRole = superadminRow?.roles?.name ?? currentOrgRow?.roles?.name ?? ''
  const preview = await getRolePreview(realRole)
  const userRole = preview?.role ?? realRole

  const { data: app } = await sb
    .from('school_applications')
    .select(`
      id, status, form_data, created_at, edited_by, edited_at,
      organization_id, school_id, class_id, person_id, interest_form_id, group_id, group_role,
      schools(name, form_config, school_type),
      school_classes(name, form_config),
      school_interest_forms(full_name, email, phone, status)
    `)
    .eq('id', id)
    .eq('organization_id', org.id)
    .single()

  if (!app) notFound()

  // Acesso é por VÍNCULO com a escola da inscrição (líder ou obreiro), não
  // pelo papel principal — ver comentário em lib/auth/unit-access.ts.
  const allowed = await canAccessSchool({ userId: user.id, orgId: org.id, role: userRole, preview }, app.school_id)
  if (!allowed) notFound()

  // Passagens por outras instituições do SISGO + CPF duplicado aqui: só a
  // gestão (quem decide a entrada). Ver lib/people/crossOrgHistory.ts.
  // Disparado agora e esperado só mais abaixo, junto com o resto.
  const crossOrgPromise: Promise<Awaited<ReturnType<typeof loadCrossOrgForApplication>>> = (async () => {
    if (!['superadmin', 'admin_base', 'lider_base', 'dh'].includes(userRole)) return { places: [], sameOrgPeople: [] }
    let personId = (app as { person_id?: string | null }).person_id ?? null
    const interestFormId = (app as { interest_form_id?: string | null }).interest_form_id ?? null
    if (!personId && interestFormId) {
      personId = (await sb.from('school_interest_forms').select('person_id').eq('id', interestFormId).maybeSingle()).data?.person_id ?? null
    }
    return loadCrossOrgForApplication({
      organizationId: app.organization_id, applicationType: 'aluno', applicationId: app.id,
      personId, formData: app.form_data, submitted: app.status !== 'rascunho', slug,
    })
  })()

  const formData = (app.form_data as Record<string, unknown>) ?? {}
  const isExterno = (formData as Record<string, unknown>).source === 'externo'
    || (Object.keys(formData).every(k => ['source', 'prefill'].includes(k)))
  const escola = app.schools as unknown as { name: string; form_config: FormConfig | null; school_type: string | null } | null
  const isEventSchool = escola?.school_type === 'evento'
  const turmaRow = app.school_classes as unknown as { name: string; form_config: FormConfig | null } | null
  const { hiddenFields, paymentInfo: schoolPaymentInfo, pix: schoolPix } = resolveFormConfig(escola?.form_config, turmaRow?.form_config)
  const hiddenFieldsSet = new Set(hiddenFields)
  // Formulário de evento por blocos (form_data.ev): sem referências nem
  // autoavaliação; o cartão do evento mostra família, hospedagem e valor.
  const eventData = readEventData(formData)
  const showPastorRef = !eventData && !hiddenFieldsSet.has('s8.pastor_bloco')
  const showAmigoRef = !eventData && !hiddenFieldsSet.has('s9.oculto')
  const groupId = (app as { group_id?: string | null }).group_id ?? null
  const [{ data: familyRows }, { data: ticketRow }] = await Promise.all([
    groupId
      ? sb.from('school_applications').select('id, group_role, status, form_data').eq('group_id', groupId).order('created_at')
      : Promise.resolve({ data: null }),
    isEventSchool
      ? sb.from('event_tickets').select('token, revoked_at, emailed_at').eq('application_id', app.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  // Ingresso do evento (qualquer formato de inscrição de evento, novo ou antigo).
  const ticketInfo = await (async () => {
    if (!isEventSchool || app.status === 'rascunho') return null
    const classId = (app as { class_id?: string | null }).class_id ?? null
    const personId = (app as { person_id?: string | null }).person_id ?? null
    const s5 = (formData.s5 as Record<string, string> | undefined) ?? {}
    const email = (s5.email ?? '').trim().toLowerCase()
    const isLeaderOrMgmt = ['superadmin', 'admin_base', 'lider_base', 'dh'].includes(userRole)
      || await canLeadSchool({ userId: user.id, orgId: org.id, role: userRole, preview }, app.school_id)
    const [accepted, lastLog] = await Promise.all([
      (async () => {
        if ((app.school_interest_forms as unknown as { status?: string } | null)?.status === 'convertido') return true
        if (!classId || !personId) return false
        const { count } = await sb.from('class_students').select('id', { count: 'exact', head: true })
          .eq('class_id', classId).eq('person_id', personId).eq('status', 'ativo')
        return !!count
      })(),
      email
        ? sb.from('email_logs').select('sent_at, status, error').eq('to_email', email).eq('school_id', app.school_id).order('sent_at', { ascending: false }).limit(1).maybeSingle()
        : Promise.resolve({ data: null }),
    ])
    const log = lastLog.data as { sent_at: string; status: string; error: string | null } | null
    const ticket = ticketRow as { token: string; revoked_at: string | null; emailed_at: string | null } | null
    return {
      ticketUrl: ticket ? ticketPageUrl(slug, ticket.token) : null,
      revoked: !!ticket?.revoked_at,
      emailedAt: ticket?.emailed_at ?? null,
      email,
      phone: s5.celular ?? (app.school_interest_forms as unknown as { phone?: string } | null)?.phone ?? '',
      holderName: (formData.s1 as Record<string, string> | undefined)?.nome ?? '',
      accepted,
      canManage: isLeaderOrMgmt,
      lastFailure: log && log.status !== 'sent' ? { at: log.sent_at, error: log.error } : null,
      isFamilyMember: !!groupId && (app as { group_role?: string | null }).group_role !== 'responsavel',
    }
  })()
  const family = ((familyRows ?? []) as { id: string; group_role: string | null; status: string; form_data: Record<string, unknown> | null }[])
    .map(r => ({
      id: r.id, role: r.group_role ?? 'dependente', nome: (r.form_data?.s1 as Record<string, string> | undefined)?.nome ?? '—', current: r.id === app.id,
      linked: !!readEventData(r.form_data)?.membro?.vinculada,
      lodging: readEventData(r.form_data)?.membro?.vinculada?.hospedagem ?? null,
    }))
  // Lista de espera: posição pela ordem de chegada (só responsáveis/individuais).
  const waitlistPosition = await (async () => {
    const classId = (app as { class_id?: string | null }).class_id ?? null
    if (!eventData?.lista_espera || eventData.membro || !classId) return null
    const { data: rows } = await sb.from('school_applications').select('id, form_data')
      .eq('class_id', classId).in('status', ['enviado', 'em_analise', 'aprovado'])
    const queue = (rows ?? [])
      .map(r => ({ id: r.id as string, ev: readEventData(r.form_data as Record<string, unknown> | null) }))
      .filter(r => r.ev?.lista_espera && !r.ev.membro)
      .sort((a, b) => (a.ev!.lista_espera!.desde).localeCompare(b.ev!.lista_espera!.desde))
    const index = queue.findIndex(r => r.id === app.id)
    return index >= 0 ? index + 1 : null
  })()

  // Formulário "incompleto": ou nunca chegou a ser enviado (ainda rascunho —
  // inclui os casos criados manualmente pra recuperar candidatos presos na
  // tela de pagamento, ver SYSTEM_ARCHITECTURE.md 24/08), ou foi enviado mas
  // a escola exige comprovante de pagamento e ele nunca foi anexado. Nos dois
  // casos o líder precisa poder reenviar o link pra pessoa terminar.
  let incompleteReason: string | null = null
  if (app.status === 'rascunho') {
    incompleteReason = 'O formulário ainda não foi enviado — a pessoa parou em algum ponto do preenchimento.'
  } else if ((schoolPaymentInfo || schoolPix) && !(formData.payment_receipt as { path?: string } | undefined)?.path
    // Evento: pago pelo Pix automático, familiar (paga o responsável) ou sem valor não tem comprovante.
    // Lista de espera: só paga quando a vaga for oferecida.
    && !(eventData && (eventData.pagamento || eventData.membro || eventData.lista_espera || (eventData.valor && eventData.valor.total <= 0)))) {
    incompleteReason = 'O formulário foi preenchido, mas o comprovante de pagamento ainda não foi anexado.'
  }
  const turma = app.school_classes as unknown as { name: string } | null
  const preform = app.school_interest_forms as unknown as { full_name?: string; email?: string; phone?: string } | null
  // Nome mudou de seção (s5 → s1) numa correção posterior — mantém o fallback
  // pra continuar lendo certo em inscrições antigas já enviadas antes disso.
  const nomeCandidato = (formData.s1 as Record<string, string> | undefined)?.nome
    ?? (formData.s5 as Record<string, string> | undefined)?.nome
    ?? preform?.full_name ?? '—'
  const paymentReceipt = formData.payment_receipt as {
    path?: string; name?: string; uploaded_at?: string; payer_name?: string
    expected?: { daily_rate: number; nights: number; people: number; total: number } | null
  } | undefined

  const DOCUMENT_LABELS: Record<string, string> = {
    doc_foto: 'Foto do rosto',
    doc_rg_frente: 'RG (frente)',
    doc_rg_verso: 'RG (verso)',
    doc_cnh: 'CNH',
    doc_cpf: 'CPF', // documentos antigos — não é mais pedido (ver S15Documentos)
    doc_outro_1: 'Outro documento de identificação',
    doc_outro_2: 'Outro documento de identificação (2)',
    doc_passaporte: 'Passaporte',
  }
  const s15Docs = (formData.s15 as Record<string, { path?: string; name?: string; type?: string; uploaded_at?: string }> | undefined) ?? {}
  const [paymentReceiptUrl, documentEntries, editedByName, [stageAdvances, advancerNames], { data: refs }, crossOrg] = await Promise.all([
    paymentReceipt?.path
      ? sb.storage.from('payment-receipts').createSignedUrl(paymentReceipt.path, 60 * 60).then(r => r.data?.signedUrl ?? null)
      : Promise.resolve(null),
    Promise.all(
      Object.entries(s15Docs)
        .filter(([, doc]) => !!doc?.path)
        .map(async ([key, doc]) => {
          const { data } = await sb.storage.from('application-documents').createSignedUrl(doc.path!, 60 * 60)
          return { key, label: DOCUMENT_LABELS[key] ?? key, doc, url: data?.signedUrl ?? null }
        })
    ),
    app.edited_by
      ? sb.auth.admin.getUserById(app.edited_by).then(({ data: editUser }) =>
        (editUser.user?.user_metadata?.full_name as string | undefined) ?? editUser.user?.email ?? null)
      : Promise.resolve(null),
    getStageAdvances(sb, 'aluno', id).then(async advances => [advances, await resolveAdvancerNames(sb, advances)] as const),
    // Formulários de referência
    sb.from('reference_forms')
      .select('type, status, form_data')
      .eq('school_application_id', id)
      .order('created_at', { ascending: true }),
    crossOrgPromise,
  ])

  const canAdvanceStage = ['superadmin', 'admin_base', 'dh'].includes(userRole)
  const advancedLabels = new Set(stageAdvances.map(a => a.to_stage))
  const ALUNO_STAGE_LABELS = ['Pré-inscrição', 'Formulário enviado', 'Em análise', 'Aprovado']
  const alunoNaturalFlags = [true, ['enviado', 'em_analise', 'aprovado'].includes(app.status), ['em_analise', 'aprovado'].includes(app.status), app.status === 'aprovado']
  const stages = stagesFromFlags(ALUNO_STAGE_LABELS, alunoNaturalFlags.map((f, i) => f || advancedLabels.has(ALUNO_STAGE_LABELS[i])))
  const currentStageLabel = stages.find(s => s.status === 'current')?.label ?? null

  const pastorRef = refs?.find(r => r.type === 'pastor')
  const amigoRef = refs?.find(r => r.type === 'amigo')

  const STATUS_COLORS: Record<string, string> = {
    rascunho: 'bg-gray-100 text-gray-600',
    enviado: 'bg-blue-100 text-blue-700',
    em_analise: 'bg-indigo-100 text-indigo-700',
    aprovado: 'bg-green-100 text-green-700',
    reprovado: 'bg-red-100 text-red-700',
  }
  const STATUS_LABELS: Record<string, string> = {
    rascunho: 'Rascunho', enviado: 'Enviado', em_analise: 'Em análise',
    aprovado: 'Aprovado', reprovado: 'Reprovado',
  }

  return (
    <>
      <RefreshOnFocus />
      {/* Header */}
      <div className="h-16 shrink-0 sticky top-0 z-10 bg-white border-b border-gray-200 px-4 md:px-6 flex items-center">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href={`/${slug}/inscricoes`}
            className="text-sm text-gray-500 hover:text-gray-800 flex items-center gap-1">
            ← Inscrições
          </Link>
          <span className="text-gray-300">/</span>
          <span className="text-sm font-semibold text-gray-900 truncate">{nomeCandidato}</span>
          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[app.status] ?? 'bg-gray-100 text-gray-500'}`}>
            {STATUS_LABELS[app.status] ?? app.status}
          </span>
          <ContactButtons name={nomeCandidato} email={preform?.email || (formData.email as string | undefined)}
            phone={preform?.phone || (formData.celular as string | undefined)}
            subject={`Sua inscrição - ${escola?.name ?? 'Escola'}`} />
        </div>
        <div className="mt-2">
          <PipelineStepper stages={stages} />
          {canAdvanceStage && (
            <AvancarEtapaControl
              currentStageLabel={currentStageLabel}
              fixed={{ applicationId: id, organizationId: app.organization_id, slug }}
              action={avancarEtapaAluno}
            />
          )}
          <AdvanceHistoryList advances={stageAdvances} names={Object.fromEntries(advancerNames)} />
        </div>
        {app.edited_at && (
          <p className="text-xs text-gray-400 mt-1">
            Editado por {editedByName ?? 'um administrador'} em {new Date(app.edited_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}
          </p>
        )}
      </div>

      <main className="p-4 md:p-6 space-y-5 max-w-4xl xl:max-w-6xl mx-auto">

        {/* Info do candidato */}
        <div className="bg-indigo-600 text-white rounded-2xl p-5">
          <p className="text-xs font-bold uppercase tracking-widest text-indigo-200 mb-1">
            {escola?.name ?? 'ETED'}{turma ? ` · ${turma.name}` : ''}
          </p>
          <h1 className="text-2xl font-black">{nomeCandidato}</h1>
          {preform?.email && <p className="text-indigo-100 text-sm mt-1">{preform.email}</p>}
          {preform?.phone && <p className="text-indigo-200 text-sm">{preform.phone}</p>}
          <p className="text-indigo-300 text-xs mt-2">
            Enviado em {new Date(app.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}
          </p>
          <div className="mt-4 pt-4 border-t border-indigo-500">
            <Link
              href={`/${slug}/inscricoes/formulario/${id}/editar`}
              className="inline-flex items-center gap-2 px-4 py-2 bg-white text-indigo-700 font-semibold text-sm rounded-xl hover:bg-indigo-50 transition-colors"
            >
              <Pencil className="size-3.5 inline -mt-0.5" /> Preencher / editar formulário
            </Link>
            <p className="text-indigo-300 text-xs mt-1.5">Edite os campos diretamente aqui no sistema.</p>
          </div>
        </div>

        <CrossOrgHistoryCard places={crossOrg.places} sameOrgPeople={crossOrg.sameOrgPeople} slug={slug} />

        {/* Tabs: Candidato / Referências */}
        <div className={`grid gap-5 ${(showPastorRef || showAmigoRef) ? 'lg:grid-cols-3' : ''}`}>
          {/* Formulário do candidato */}
          <div className={`space-y-3 ${(showPastorRef || showAmigoRef) ? 'lg:col-span-2' : ''}`}>
            <h2 className="text-xs font-bold text-gray-500 uppercase tracking-widest px-1">Formulário do Candidato</h2>

            {paymentReceipt?.path && (
              <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3">
                <ReceiptText className="size-5 shrink-0 text-green-700 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-green-900">Comprovante de pagamento</p>
                  <p className="truncate text-xs text-green-700">{paymentReceipt.name ?? 'Arquivo enviado pelo candidato'}</p>
                  {paymentReceipt.uploaded_at && (
                    <p className="mt-0.5 text-xs text-green-600">
                      Enviado em {new Date(paymentReceipt.uploaded_at).toLocaleString('pt-BR')}
                    </p>
                  )}
                  {paymentReceipt.payer_name && (
                    <p className="mt-1 text-xs text-green-800">Responsável pelo pagamento: <strong>{paymentReceipt.payer_name}</strong></p>
                  )}
                  {paymentReceipt.expected && (
                    <p className="mt-0.5 text-xs text-green-800">
                      Valor esperado: <strong>{formatBRL(paymentReceipt.expected.total)}</strong>
                      {' '}({paymentReceipt.expected.nights} diária(s) de {formatBRL(paymentReceipt.expected.daily_rate)}
                      {paymentReceipt.expected.people === 2 ? ' · casal, 2 pessoas' : ''})
                    </p>
                  )}
                </div>
                {paymentReceiptUrl && (
                  <a href={paymentReceiptUrl} target="_blank" rel="noopener noreferrer"
                    className="shrink-0 rounded-lg bg-green-700 px-3 py-2 text-xs font-semibold text-white hover:bg-green-800">
                    Abrir
                  </a>
                )}
              </div>
            )}

            {documentEntries.length > 0 && (
              <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
                <p className="text-sm font-semibold text-gray-900 mb-2.5">Documentos enviados</p>
                <DocumentPreviewGrid
                  documents={documentEntries.map(({ key, label, doc, url }) => ({
                    key, label, url, isImage: !!doc.type?.startsWith('image/'), fileName: doc.name ?? null,
                  }))}
                />
              </div>
            )}

            {isExterno && (
              <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                <FileText className="size-5 text-gray-400 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-amber-800">Formulário recebido por outro meio</p>
                  <p className="text-xs text-amber-700 mt-0.5">
                    Este candidato entregou o formulário preenchido fora do sistema (impresso, PDF ou outra plataforma).
                    Use o botão acima para digitar as respostas aqui.
                  </p>
                </div>
              </div>
            )}

            {eventData && (
              <EventApplicationCard slug={slug} eventData={eventData} formData={formData} family={family}
                organizationId={org.id} applicationId={app.id} canManage={!!ticketInfo?.canManage} waitlistPosition={waitlistPosition} />
            )}

            {ticketInfo && (
              <SectionCard title="Ingresso do evento">
                <div className="mt-2">
                  <EventTicketPanel slug={slug} organizationId={org.id} applicationId={app.id}
                    eventName={turma?.name ?? escola?.name ?? 'o evento'} {...ticketInfo} />
                </div>
              </SectionCard>
            )}

            {/* Autoavaliação */}
            {!eventData && (
              <SectionCard title="Autoavaliação">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                  {AUTOAVAL_AREAS.map(area => {
                    const key = `autoaval_${area.toLowerCase().replace(/\s/g, '_')}`
                    const val = (formData.s11 as Record<string, string>)?.[key]
                    return (
                      <div key={area} className="flex items-center justify-between gap-2 bg-gray-50 rounded-lg px-3 py-2">
                        <span className="text-xs text-gray-700">{area}</span>
                        {val ? (
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${AVAL_COLORS[val] ?? 'bg-gray-100 text-gray-500'}`}>
                            {AVAL_LABELS[val] ?? val}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400">— não informado —</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </SectionCard>
            )}

            {/* Seções gerais */}
            {SECTIONS.map((section, i) => {
              const sectionKeys = ['s1', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 's12', 's13', 's14']
              const sectionKey = sectionKeys[i] as keyof typeof formData
              const data = (formData[sectionKey] as Record<string, string> | undefined) ?? {}
              // Evento: só as seções que o formulário por blocos preenche, e só os campos respondidos.
              if (eventData && !['s1', 's4', 's5', 's8', 's12'].includes(sectionKey as string)) return null
              if (eventData && !Object.values(data).some(v => typeof v === 'string' && v.trim())) return null

              return (
                <SectionCard key={section.title} title={eventData && sectionKey === 's4' ? 'Evento e hospedagem' : section.title}>
                  <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6">
                    {section.fields
                      .filter(f => !(f.hideEmpty || eventData) || (typeof data[f.key] === 'string' && data[f.key].trim()))
                      .map(f => (
                        <FieldRow key={f.key} label={f.label} value={f.valueLabels?.[data[f.key]] ?? data[f.key]} type={f.type} />
                      ))}
                  </div>
                </SectionCard>
              )
            })}
          </div>

          {/* Painel lateral: referências */}
          {(showPastorRef || showAmigoRef) && (
            <div className="space-y-3">
              <h2 className="text-xs font-bold text-gray-500 uppercase tracking-widest px-1">Referências</h2>
              {showPastorRef && (
                <ReferenceModal
                  tipo="pastor"
                  data={pastorRef?.form_data as Record<string, string> | null}
                  status={(pastorRef?.status ?? 'pendente') as 'pendente' | 'enviado'}
                  slug={slug}
                  applicationId={id}
                />
              )}
              {showAmigoRef && (
                <ReferenceModal
                  tipo="amigo"
                  data={amigoRef?.form_data as Record<string, string> | null}
                  status={(amigoRef?.status ?? 'pendente') as 'pendente' | 'enviado'}
                  slug={slug}
                  applicationId={id}
                />
              )}
            </div>
          )}
        </div>

        {incompleteReason && (
          <IncompleteFormLinkCard
            reason={incompleteReason}
            onGenerateLink={reenviarLinkFormulario.bind(null, { slug, organizationId: app.organization_id, applicationId: id })}
          />
        )}

      </main>
    </>
  )
}

const FAMILY_ROLE_LABEL: Record<string, string> = { responsavel: 'Responsável', conjuge: 'Cônjuge', filho: 'Filho(a)', dependente: 'Dependente' }
const CATEGORY_LABEL: Record<string, string> = { masculina: 'Quarto masculino', feminina: 'Quarto feminino', casal: 'Quarto de casal', familia: 'Quarto de família' }

function EventApplicationCard({ slug, eventData, formData, family, organizationId, applicationId, canManage, waitlistPosition }: {
  slug: string
  eventData: EventFormData
  formData: Record<string, unknown>
  family: { id: string; role: string; nome: string; current: boolean; linked: boolean; lodging: 'familia' | 'separada' | null }[]
  organizationId: string
  applicationId: string
  canManage: boolean
  waitlistPosition: number | null
}) {
  const s4 = (formData.s4 as Record<string, string> | undefined) ?? {}
  const members = eventMembers(eventData)
  const valor = eventData.valor
  const nome = (formData.s1 as Record<string, string> | undefined)?.nome ?? ''
  const fmt = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
  const linked = eventData.membro?.vinculada
  return (
    <SectionCard title="Inscrição do evento">
      <div className="mt-2 space-y-4 text-sm">
        {eventData.lista_espera && (
          <div className="rounded-lg border-2 border-amber-300 bg-amber-50 p-3 space-y-2">
            <p className="font-bold text-amber-900">
              Lista de espera{waitlistPosition ? ` · ${waitlistPosition}º da fila` : ''}
              <span className="ml-1 font-normal text-amber-800">desde {fmt(eventData.lista_espera.desde)}</span>
            </p>
            <p className="text-xs text-amber-800">Não ocupa vaga e não pagou. Quando alguém desistir, ofereça a vaga: a pessoa recebe o aviso (e o link para pagar, se houver valor).</p>
            {canManage && !eventData.membro && <OfferSpotButton slug={slug} organizationId={organizationId} applicationId={applicationId} nome={nome} />}
            {eventData.membro && <p className="text-xs text-amber-800">A vaga é oferecida na inscrição do responsável.</p>}
          </div>
        )}
        {eventData.vaga_oferecida_em && !eventData.lista_espera && (
          <p className="rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800">Saiu da lista de espera: vaga oferecida em {fmt(eventData.vaga_oferecida_em)}.</p>
        )}
        {linked && eventData.membro && (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 space-y-2">
            <p className="text-indigo-950">
              Tinha inscrição própria e foi vinculada à família de{' '}
              <Link href={`/${slug}/inscricoes/formulario/${eventData.membro.responsavel_application_id}`} className="font-semibold text-indigo-700 hover:underline">{eventData.membro.responsavel_nome}</Link>
              {' '}em {fmt(linked.em)}. O pagamento e o ingresso continuam sendo desta inscrição.
            </p>
            {linked.hospedagem && (
              <p className="text-xs text-indigo-900">
                {linked.hospedagem === 'familia'
                  ? 'Hospedagem: passou a ficar no quarto da família (a hospitalidade foi avisada).'
                  : 'Hospedagem: continua separada, na acomodação desta inscrição.'}
              </p>
            )}
            {canManage && <UnlinkFamilyButton slug={slug} organizationId={organizationId} applicationId={applicationId} nome={nome} responsavel={eventData.membro.responsavel_nome} />}
          </div>
        )}
        {family.length > 1 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-amber-800 mb-1.5">Inscrição de família ({family.length} pessoas)</p>
            <ul className="space-y-1">
              {family.map(f => (
                <li key={f.id} className="flex items-center gap-2">
                  <span className="text-xs text-amber-700 w-24 shrink-0">{FAMILY_ROLE_LABEL[f.role] ?? 'Familiar'}</span>
                  {f.current
                    ? <span className="font-semibold text-gray-900">{f.nome} (esta)</span>
                    : <Link href={`/${slug}/inscricoes/formulario/${f.id}`} className="font-medium text-indigo-700 hover:underline">{f.nome}</Link>}
                  {f.linked && <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">inscrição própria vinculada</span>}
                  {f.lodging === 'separada' && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700">hospeda separado</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {eventData.membro && !linked && family.length <= 1 && (
          <p className="text-gray-700">Familiar de <Link href={`/${slug}/inscricoes/formulario/${eventData.membro.responsavel_application_id}`} className="font-semibold text-indigo-700 hover:underline">{eventData.membro.responsavel_nome}</Link></p>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <p><span className="text-gray-500">Hospedagem: </span>
            <span className="font-medium text-gray-900">{eventData.hospedagem === 'sem' ? 'Sem hospedagem (só o evento)' : eventData.hospedagem === 'com' ? 'Com hospedagem' : '—'}</span></p>
          {s4.categoria_hospedagem && (
            <p><span className="text-gray-500">Acomodação: </span><span className="font-medium text-gray-900">{CATEGORY_LABEL[s4.categoria_hospedagem] ?? s4.categoria_hospedagem}</span></p>
          )}
        </div>
        {members.length > 0 && !eventData.membro && (
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Familiares informados — saúde</p>
            {members.map(m => (
              <div key={m.key} className="rounded-lg bg-gray-50 px-3 py-2">
                <p className="font-medium text-gray-900">{m.nome} <span className="text-xs text-gray-500">· {FAMILY_ROLE_LABEL[m.parentesco]} · {m.data_nascimento ? new Date(`${m.data_nascimento}T12:00:00`).toLocaleDateString('pt-BR') : ''}</span></p>
                {[['Alergias', m.alergias], ['Restrição alimentar', m.restricao_alimentar], ['Medicamento', m.medicamento], ['Condição de saúde', m.condicao]]
                  .filter(([, v]) => v).map(([label, v]) => <p key={label} className="text-xs text-gray-700">{label}: {v}</p>)}
              </div>
            ))}
          </div>
        )}
        {valor && (
          <div className="rounded-lg border border-green-200 bg-green-50 p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-green-800 mb-1.5">Valor calculado no envio{valor.nights != null ? ` · ${valor.nights} diária(s)` : ''}</p>
            {valor.lines.map((l, i) => (
              <div key={i} className="text-green-900">
                <p className="flex justify-between gap-3">
                  <span>{l.nome}{l.percent < 100 ? ` (${l.percent}%)` : ''}</span>
                  <span className="font-semibold">{l.vinculada ? 'inscrição própria' : l.amount > 0 ? formatBRL(l.amount) : 'gratuito'}</span>
                </p>
                {(l.pacote || l.unidades || l.adicionais?.length) && (
                  <p className="text-xs text-green-800">
                    {[l.pacote, l.unidades ? `${l.unidades.n} ${l.unidades.tipo === 'dia' ? 'dia(s)' : 'noite(s)'}` : null, ...(l.adicionais ?? []).map(a => `+ ${a.titulo} (${formatBRL(a.valor)})`)].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            ))}
            <p className="mt-1 flex justify-between gap-3 border-t border-green-200 pt-1 font-bold text-green-900">
              <span>Total</span><span>{valor.total > 0 ? formatBRL(valor.total) : 'gratuito'}</span>
            </p>
          </div>
        )}
        {eventData.pagamento && (
          <p className="rounded-lg bg-green-600 px-3 py-2 text-sm font-semibold text-white">
            Pago pelo Pix automático: {formatBRL(eventData.pagamento.valor)} em {new Date(eventData.pagamento.pago_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
          </p>
        )}
        {eventData.pacote && (
          <p><span className="text-gray-500">Pacote: </span><span className="font-medium text-gray-900">{eventData.pacote.titulo}</span>
            {eventData.pacote.dias?.length ? <span className="text-xs text-gray-500"> · dias {eventData.pacote.dias.map(d => d.slice(8, 10) + '/' + d.slice(5, 7)).join(', ')}</span> : null}</p>
        )}
        {eventData.membro && !linked && (
          <p className="text-xs text-gray-500">O pagamento é feito na inscrição do responsável.</p>
        )}
        {(eventData.aceite_termos === 'sim' || eventData.aceite_menores === 'sim' || eventData.aceite_orientacoes === 'sim') && (
          <p className="text-xs text-gray-500">
            Aceites: {[eventData.aceite_termos === 'sim' && 'termos do evento', eventData.aceite_menores === 'sim' && 'responsável pelos menores', eventData.aceite_orientacoes === 'sim' && 'orientações de hospedagem'].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
    </SectionCard>
  )
}
