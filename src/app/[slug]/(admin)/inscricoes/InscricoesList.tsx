'use client'

import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { useFormStatus } from 'react-dom'
import { Search, ClipboardList, Mail, MessageCircle, ChevronDown, Link2, Loader2, RefreshCw } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { RecusarModal, ExcluirModal } from './RecusarModal'
import { DisponibilizarFormularioButton } from './DisponibilizarFormularioButton'
import { PipelineStepper } from '@/components/inscricoes/PipelineStepper'
import { stagesFromFlags, obreiroStagesFrom, OBREIRO_STAGE_ANCHOR } from '@/components/inscricoes/pipelineStages'
import Link from '@/components/ui/PrefetchLink'
import { ScopeChip } from '@/components/ui/ScopeChip'
import { EmptyState } from '@/components/ui/EmptyState'
import type { ApplicationTurn } from '@/lib/staff/applicationTurns'
import BackgroundChecksSection, { type BackgroundCheck } from './formulario-obreiro/[id]/BackgroundChecksSection'
import { solicitarHospedagemObreiro, reenviarEmailFormularioObreiro } from './formulario-obreiro/[id]/actions'
import { toast } from 'sonner'
import { solicitarHospedagemAluno } from './formulario/[id]/actions'
import { checkInscricoesUpdates } from './actions'
import {
  EditarPreInscricaoButton,
  EditarPreInscricaoObreiroButton,
  MarcarRecebidoExternoButton,
} from './InscricoesModals'
import { Tooltip } from '@/components/ui/Tooltip'
import { useAccount } from '@/components/layout/account-context'
import type { PersonFinanceSummary } from '@/lib/finance/personFinanceStatus'
import { PersonFinanceBadge } from '@/components/finance/PersonFinanceBadge'
import { FinancePendingConfirmButton } from '@/components/finance/FinancePendingConfirmButton'
import { participantNoun } from '@/lib/schools'
import { SubmitButton } from '@/components/ui/SubmitButton'

/** reviewed: conferida pelo DH (só candidatura de obreiro). */
type RefEntry = { status: string; data: Record<string, string> | null; reviewed?: boolean }

type InscricaoItem = {
  id: string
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
  bgCheckSummary?: { total: number; pendentes: number; reprovados: number; flagged: number; expirados: number } | null
  backgroundChecks?: BackgroundCheck[]
  assumedByName?: string | null
  createdByName?: string | null
  viaInviteLink?: boolean
  refSummary?: { pastor: RefEntry | null; amigo: RefEntry | null } | null
  pastorSkipped?: boolean
  amigoSkipped?: boolean
  hospedagemSkipped?: boolean
  advancedStages?: string[]
  hospedagemResolved?: boolean
  hospedagemStatus?: string | null
  hospedagemArrivalDate?: string | null
  hospedagemDepartureDate?: string | null
  candidateArrivalDate?: string | null
  candidateDepartureDate?: string | null
  /** Inscrição de hospedagem de casal (uma por casal): nome do cônjuge. */
  lodgingSpouseName?: string | null
  /** Inscrição de família do formulário de evento (uma linha por pessoa, ligadas pelo responsável). */
  familyGroup?: { role: 'responsavel' | 'conjuge' | 'filho' | 'dependente'; responsavelNome: string; size: number; otherNames: string[] } | null
  waitlist?: boolean
  /** Pedido de aluno da ETED (migration 178): parecer do líder da escola. */
  studentRequest?: { opinion: string; opinionLabel: string; comment: string | null; leaderName: string | null; schoolName: string | null; className: string | null; leaderAt: string | null } | null
  financeSummary?: PersonFinanceSummary | null
  /** De quem é a vez (lib/staff/applicationTurns). */
  turn?: ApplicationTurn
}

// Nome no pedido de hospedagem — inscrição de casal é uma só pelos dois, e a
// hospitalidade precisa saber que são 2 pessoas.
function hospedagemGuestName(item: { nome: string; lodgingSpouseName?: string | null; familyGroup?: InscricaoItem['familyGroup'] }): string {
  if (item.familyGroup?.role === 'responsavel' && item.familyGroup.otherNames.length) {
    return `${item.nome} + família: ${item.familyGroup.otherNames.join(', ')} (${item.familyGroup.size} pessoas)`
  }
  return item.lodgingSpouseName ? `${item.nome} e ${item.lodgingSpouseName} (casal, 2 pessoas)` : item.nome
}

const FAMILY_ROLE_LABEL: Record<string, string> = { responsavel: 'Responsável', conjuge: 'Cônjuge', filho: 'Filho(a)', dependente: 'Dependente' }

type HistoricoItem = {
  id: string
  tipo: string
  nome: string
  escola: string | null
  motivo: string
  recusadoPor: string | null
  recusadoPorId: string | null
  status: string
  criadoEm: string
  recusadoEm: string
}

type OpenClassOption = {
  id: string
  school_id: string
  name: string
  starts_at: string | null
  schoolName: string | null
}

type Props = {
  items: InscricaoItem[]
  historico: HistoricoItem[]
  slug: string
  orgId: string
  initialTab: string
  initialEtapa: string
  initialVez: Vez
  /** Filtro "de quem é a vez": só para a gestão. */
  showTurnFilter: boolean
  hideAlunoTipo: boolean
  /** A instituição pede recomendação de amigo na inscrição de obreiro. */
  amigoRequired: boolean
  linksAluno: ReactNode
  linksObreiro: ReactNode
  /** Card "Convidar obreiro" (o mesmo do Quadro de Obreiros), no topo da aba Obreiros. */
  inviteObreiro?: ReactNode
  openClasses: OpenClassOption[]
  allSchools: Array<{ id: string; name: string }>
  allMinistries: Array<{ id: string; name: string }>
  canWrite: boolean
  canWriteEted: boolean
  canWriteObreiro: boolean
  allowedSchoolIds: string[] | null
  quota: { exceeded: boolean; dailyExceeded: boolean }
  initialQuery: string
  /** Filtro de contexto vindo da URL (?unidade=escola:<id>|ministerio:<id> ou ?turma=<id>), já resolvido no servidor. */
  scope?: { classId: string | null; schoolIds: string[]; ministryIds: string[]; label: string; backHref: string } | null
  updateStatus: (formData: FormData) => Promise<void>
  recusar: (formData: FormData) => Promise<void>
  aprovar: (formData: FormData) => Promise<void>
  salvarPalavraLider: (formData: FormData) => Promise<void>
  assumirPreInscricaoObreiro: (formData: FormData) => Promise<void>
  disponibilizarFormulario: (formData: FormData) => Promise<{ url?: string; error?: string; emailWarning?: string; schoolId?: string }>
  disponibilizarFormularioObreiro: (formData: FormData) => Promise<{ url?: string; error?: string; emailWarning?: string }>
  editarPreInscricao: (formData: FormData) => Promise<void>
  editarPreInscricaoObreiro: (formData: FormData) => Promise<void>
  marcarRecebidoExternamente: (formData: FormData) => Promise<void>
  marcarRecebidoExternamenteObreiro: (formData: FormData) => Promise<void>
  encaminharParaEscola: (formData: FormData) => Promise<void>
  encaminharParaMinisterio: (formData: FormData) => Promise<void>
  reencaminharObreiro: (formData: FormData) => Promise<void>
  solicitarTransferenciaEscola: (formData: FormData) => Promise<{ error?: string; success?: boolean }>
  solicitarTransferenciaObreiro: (formData: FormData) => Promise<{ error?: string; success?: boolean }>
}

export type Vez = 'todas' | 'dh' | 'hospitalidade' | 'outros'

const VEZ_LABEL: Record<Vez, string> = {
  dh: 'Precisa do DH', hospitalidade: 'Com a hospitalidade', outros: 'Esperando outras pessoas', todas: 'Todas',
}

function matchesVez(i: { turn?: ApplicationTurn; status: string }, vez: Vez) {
  if (vez === 'todas') return true
  if (isFinalizado(i.status) || !i.turn) return false
  if (vez === 'dh') return i.turn.dh.length > 0
  if (vez === 'hospitalidade') return i.turn.hospitalidade
  return i.turn.dh.length === 0 && !i.turn.hospitalidade
}

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  pendente:           { label: 'Pendente',      color: 'bg-yellow-100 text-yellow-700' },
  formulario_enviado: { label: 'Form. enviado', color: 'bg-blue-100 text-blue-700' },
  em_contato:         { label: 'Em contato',   color: 'bg-purple-100 text-purple-700' },
  em_analise:         { label: 'Em análise',   color: 'bg-blue-100 text-blue-700' },
  convertido:         { label: 'Convertido',   color: 'bg-green-100 text-green-700' },
  aprovado:           { label: 'Aprovado',     color: 'bg-green-100 text-green-700' },
  reprovado:          { label: 'Reprovado',    color: 'bg-red-100 text-red-700' },
  descartado:         { label: 'Recusado',     color: 'bg-gray-100 text-gray-500' },
  cancelado:          { label: 'Cancelado',    color: 'bg-gray-100 text-gray-500' },
}

function urgencyBorderColor(dias: number) {
  if (dias <= 1) return 'border-l-green-400'
  if (dias === 2) return 'border-l-yellow-400'
  if (dias === 3) return 'border-l-orange-400'
  return 'border-l-red-500'
}

function urgencyBadge(dias: number) {
  if (dias === 0) return { label: 'Hoje', color: 'bg-green-100 text-green-700' }
  if (dias === 1) return { label: '1d',   color: 'bg-green-100 text-green-700' }
  if (dias === 2) return { label: '2d',   color: 'bg-yellow-100 text-yellow-700' }
  if (dias === 3) return { label: '3d',   color: 'bg-orange-100 text-orange-700' }
  return { label: `${dias}d`, color: 'bg-red-100 text-red-700' }
}

const isFinalizado = (s: string) =>
  ['convertido', 'aprovado', 'descartado', 'reprovado', 'cancelado', 'excluido'].includes(s)

// Aluno e obreiro são processos diferentes (etapas, quem decide, o que vem
// depois) — nunca numa lista misturada. Antes havia uma aba "Todas" que
// juntava os dois e confundia as contagens.
const TIPO_TABS = [
  { key: 'aluno',   label: 'Alunos' },
  { key: 'obreiro', label: 'Obreiros' },
]
const trackOf = (i: { tipo: string }) => (i.tipo === 'obreiro' || i.tipo === 'pre_inscricao_obreiro' ? 'obreiro' : 'aluno')

const ETAPA_TABS = [
  // 'todas' = todas as etapas ATIVAS (sem os finalizados) — daí o nome.
  { key: 'todas',         label: 'Em andamento' },
  { key: 'pre_inscricao', label: 'Pré-inscrição' },
  { key: 'candidatura',   label: 'Candidatura' },
  { key: 'finalizados',   label: 'Finalizados' },
]

function matchesTipo(i: { tipo: string }, key: string) {
  if (key === 'todas') return true
  if (key === 'aluno') return i.tipo === 'pre_inscricao' || i.tipo === 'aluno'
  return i.tipo === 'pre_inscricao_obreiro' || i.tipo === 'obreiro'
}
// "Finalizados" agrupa por status (concluído em qualquer etapa), não por tipo —
// um candidato aceito continua com o mesmo `tipo` de quando estava em
// pré-inscrição, então rotear só por tipo o deixaria preso na aba errada.
function matchesEtapa(i: { tipo: string; status: string }, key: string) {
  if (key === 'finalizados') return isFinalizado(i.status)
  // Finalizado só aparece em "Finalizados" — inclusive "Todas as etapas" é
  // só as etapas ativas do processo, não um "todos os registros, sempre".
  if (isFinalizado(i.status)) return false
  if (key === 'todas') return true
  if (key === 'pre_inscricao') return i.tipo === 'pre_inscricao' || i.tipo === 'pre_inscricao_obreiro'
  return i.tipo === 'aluno' || i.tipo === 'obreiro'
}

const ALUNO_STAGE_LABELS = ['Pré-inscrição', 'Formulário enviado', 'Em análise', 'Aprovado']

// Mesma regra de lib/staff/unitCandidates (Quadro de Obreiros) — mexeu aqui,
// confira lá também.
function obreiroStages(item: InscricaoItem, amigoRequired: boolean) {
  const bg = item.bgCheckSummary
  const adv = new Set(item.advancedStages ?? [])
  return obreiroStagesFrom({
    amigoRequired,
    // Rascunho aparece como pré-inscrição: ter respostas não é ter enviado.
    formSubmitted: item.tipo === 'obreiro',
    // Recomendação só conclui depois da conferência do DH.
    pastorDone: (item.refSummary?.pastor?.status === 'enviado' && !!item.refSummary.pastor.reviewed) || !!item.pastorSkipped || adv.has('Recomendação do pastor'),
    amigoDone: (item.refSummary?.amigo?.status === 'enviado' && !!item.refSummary.amigo.reviewed) || !!item.amigoSkipped || adv.has('Recomendação do amigo'),
    bgDone: (!!bg && bg.total > 0 && bg.pendentes === 0) || (!bg && item.tipo === 'obreiro' && item.status === 'aprovado') || adv.has('Verificação de antecedentes'),
    hospedagemDone: !!item.hospedagemResolved || !!item.hospedagemSkipped || adv.has('Hospedagem'),
    approved: item.status === 'aprovado',
  })
}

// Uma recomendação só "bloqueia" se ela chegou a ser solicitada (link
// gerado) — não são obrigatórias pra aceitar o aluno, então uma referência
// nunca pedida não deve travar a etapa.
function alunoRefsOk(item: InscricaoItem) {
  const pastor = item.refSummary?.pastor
  const amigo = item.refSummary?.amigo
  return (!pastor || pastor.status === 'enviado') && (!amigo || amigo.status === 'enviado')
}

function alunoStages(item: InscricaoItem) {
  // "Formulário enviado" = o convite foi mandado (status avança assim que o
  // link/e-mail sai, mesmo que o candidato ainda não tenha respondido nada).
  // Não confundir com "preencheu" — por isso não usamos hasFormData aqui.
  const convited = ['formulario_enviado', 'em_analise', 'convertido'].includes(item.status)
  const approved = item.status === 'convertido'
  // "Em análise" só fecha (e libera a etapa "Aprovado" para virar a atual)
  // quando o formulário foi preenchido E toda recomendação solicitada
  // (pastor/amigo) já foi respondida — até lá, mesmo com o formulário
  // pronto, o candidato continua (corretamente) "em análise". Mas aceitar o
  // aluno nunca dependeu das recomendações estarem prontas — se o líder já
  // aprovou mesmo com alguma pendente, a barra não pode ficar "presa" em
  // "Em análise": aprovado sempre implica as etapas anteriores concluídas.
  const formSubmitted = !!item.hasFormData && (alunoRefsOk(item) || approved)
  return stagesFromFlags(ALUNO_STAGE_LABELS, [true, convited, formSubmitted, approved])
}

// Recomendações (pastor/amigo) só fazem sentido depois que o formulário foi
// preenchido — é o próprio formulário que gera o pedido pro pastor/amigo, e
// como não são obrigatórias pra aceitar o aluno, mostrar isso antes ou depois
// da etapa "Em análise" só duplicaria informação sem ajudar. Aparece só
// enquanto o candidato está de fato "em análise" (formulário pronto, decisão
// pendente) — não antes (nada pra mostrar) nem depois de aprovado (já resolvido).
function alunoShowRecomendacoes(item: InscricaoItem) {
  return !!item.hasFormData && item.status !== 'convertido'
}

function refLabel(entry: { status: string } | null | undefined): { text: string; color: string } {
  if (!entry) return { text: 'não solicitada', color: 'bg-gray-100 text-gray-400' }
  if (entry.status === 'enviado') return { text: 'respondeu ✓', color: 'bg-green-100 text-green-700' }
  return { text: 'aguardando resposta', color: 'bg-amber-100 text-amber-700' }
}

function StatusDropdown({ item, label, color, options, updateStatus }: {
  item: InscricaoItem
  label: string
  color: string
  options: { value: string; label: string }[]
  updateStatus: (formData: FormData) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={`text-xs font-medium px-2 py-0.5 rounded-full ${color} inline-flex items-center gap-1 hover:ring-2 hover:ring-offset-1 hover:ring-gray-300 transition-shadow`}
      >
        {label}
        <svg className="size-3" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
        </svg>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full mt-1 z-20 min-w-[10rem] rounded-lg border border-gray-200 bg-white shadow-lg py-1">
            {options.map(opt => (
              <form key={opt.value} action={updateStatus}>
                <input type="hidden" name="id" value={item.id} />
                <input type="hidden" name="tipo" value={item.tipo} />
                <input type="hidden" name="status" value={opt.value} />
                <SubmitButton onClick={() => setOpen(false)}
                  className="w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50">
                  {opt.label}
                </SubmitButton>
              </form>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

// Ação rápida direta no card da lista — antes só dava pra reenviar o
// e-mail entrando em Detalhes, o que atrasava um caso comum (formulário
// ainda não preenchido, candidato avisa que o e-mail não chegou).
function ReenviarEmailButton({ slug, orgId, applicationId }: { slug: string; orgId: string; applicationId: string }) {
  const [pending, startTransition] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(async () => {
        try {
          await reenviarEmailFormularioObreiro({ slug, organizationId: orgId, applicationId })
          toast.success('E-mail reenviado')
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Não foi possível reenviar o e-mail')
        }
      })}
      className="text-xs px-3 py-1.5 border border-indigo-200 text-indigo-700 hover:bg-indigo-50 rounded-lg transition-colors disabled:opacity-60"
    >
      {pending ? 'Reenviando…' : 'Reenviar e-mail'}
    </button>
  )
}

function AssumirConversaButton({ onClick }: { onClick: () => void }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} onClick={onClick}
      className="text-xs text-indigo-600 hover:text-indigo-800 underline disabled:opacity-50">
      {pending ? 'Assumindo…' : 'Assumir conversa'}
    </button>
  )
}

function AceitarAlunoButton({ formularioPreenchido, noun = 'aluno' }: { formularioPreenchido: boolean; noun?: string }) {
  const { pending } = useFormStatus()
  const disabled = !formularioPreenchido || pending
  return (
    <button
      type="submit"
      disabled={disabled}
      className={`w-full text-xs px-3 py-2 rounded-lg font-semibold transition-colors ${formularioPreenchido ? 'bg-green-50 text-green-700 hover:bg-green-100 disabled:opacity-60' : 'bg-gray-100 text-gray-400 cursor-not-allowed'}`}
    >
      {pending
        ? <><Loader2 className="size-3.5 inline -mt-0.5 animate-spin" /> Aceitando…</>
        : formularioPreenchido ? `✓ Aceitar ${noun}` : `✓ Aceitar ${noun} (aguardando formulário)`}
    </button>
  )
}

// Data de chegada pode ser informada a qualquer momento do processo (não só
// depois de aprovado) — vira pendência pra hospitalidade já ir verificando
// disponibilidade em paralelo, conforme migration 099.
function DataChegadaField({ slug, organizationId, ministryId, staffApplicationId, guestName, guestType, prefillDate, prefillDeparture, submitLabel, hint, action }: {
  slug: string
  organizationId: string
  ministryId: string | null
  staffApplicationId: string
  guestName: string
  guestType: 'obreiro' | 'aluno'
  prefillDate?: string | null
  prefillDeparture?: string | null
  submitLabel?: string
  hint?: string
  action: (params: { slug: string; organizationId: string; ministryId: string | null; staffApplicationId: string; guestName: string; arrivalDate: string; departureDate?: string | null; notes: string | null }) => Promise<void>
}) {
  const [arrivalDate, setArrivalDate] = useState(prefillDate ?? '')
  const [departureDate, setDepartureDate] = useState(prefillDeparture ?? '')
  const [done, setDone] = useState(false)
  const [pending, startTransition] = useTransition()
  const router = useRouter()

  return (
    <div className="mt-1.5 space-y-1.5">
      <p className="text-amber-800">{hint ?? 'Assim que informada, a hospitalidade já pode verificar disponibilidade em paralelo ao restante do processo.'}</p>
      <div className="grid grid-cols-2 gap-1.5">
        <div>
          <label className="block text-[11px] text-amber-700 mb-0.5">Chegada</label>
          <input type="date" value={arrivalDate} onChange={e => { setArrivalDate(e.target.value); setDone(false) }}
            className="w-full rounded-lg border border-amber-200 bg-white px-2 py-1.5 text-xs text-gray-700" />
        </div>
        <div>
          <label className="block text-[11px] text-amber-700 mb-0.5">Saída prevista (opcional)</label>
          <input type="date" value={departureDate} onChange={e => { setDepartureDate(e.target.value); setDone(false) }}
            className="w-full rounded-lg border border-amber-200 bg-white px-2 py-1.5 text-xs text-gray-700" />
        </div>
      </div>
      <p className="text-[11px] text-amber-700">
        {guestType === 'obreiro'
          ? 'Deixe em branco se o obreiro vier residir de forma permanente — dá pra definir depois, no desligamento ou transferência.'
          : 'Geralmente é o fim da turma, mas pode deixar em branco e ajustar depois — não trava a hospitalidade.'}
      </p>
      <div className="flex items-center gap-1.5">
        <button type="button" disabled={pending || !arrivalDate}
          onClick={() => startTransition(async () => {
            await action({ slug, organizationId, ministryId, staffApplicationId, guestName, arrivalDate, departureDate: departureDate || null, notes: null })
            setDone(true)
            router.refresh()
          })}
          className="text-xs px-3 py-1.5 bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-60 rounded-lg transition-colors font-semibold whitespace-nowrap">
          {pending ? 'Enviando…' : submitLabel ?? 'Avisar hospitalidade'}
        </button>
      </div>
      {done && <p className="text-green-700">✓ Enviado à hospitalidade.</p>}
    </div>
  )
}

// Muitas escolas/ministérios já combinam data fixa com a hospitalidade antes
// mesmo da inscrição — por isso fica escondido num botão discreto em vez de
// um bloco grande sempre aberto, e só quando ainda não há nenhuma data.
function InformarChegadaButton(props: Parameters<typeof DataChegadaField>[0]) {
  const [open, setOpen] = useState(false)
  return (
    <div className="col-span-2">
      <button type="button" onClick={() => setOpen(true)}
        className="w-full text-xs px-3 py-2 bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors font-medium">
        Informar data de chegada d{props.guestType === 'aluno' ? 'o aluno' : 'o obreiro'}
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="Data de chegada" subtitle={props.guestName}>
        <div className="p-5">
          <DataChegadaField {...props} />
        </div>
      </Modal>
    </div>
  )
}

const ACTION_BUTTON_TONES = {
  violet: 'bg-violet-50 text-violet-700 hover:bg-violet-100 border-violet-200',
  blue: 'bg-blue-50 text-blue-700 hover:bg-blue-100 border-blue-200',
  green: 'bg-green-600 text-white hover:bg-green-700 border-green-600 font-semibold',
}

// Botão que abre um modal com um formulário dentro — reaproveitado sempre
// que um formulário secundário (encaminhar, palavra ao obreiro, etc.)
// ocuparia espaço permanente no card só de existir; assim fica escondido
// atrás de um botão até a pessoa realmente precisar dele.
function ActionModalButton({ label, subtitle, tone = 'violet', children }: {
  label: string
  subtitle?: string
  tone?: keyof typeof ACTION_BUTTON_TONES
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="col-span-2">
      <button type="button" onClick={() => setOpen(true)}
        className={`w-full text-xs px-3 py-2 border rounded-lg transition-colors font-medium ${ACTION_BUTTON_TONES[tone]}`}>
        {label}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={label} subtitle={subtitle}>
        <div className="p-5">{children}</div>
      </Modal>
    </div>
  )
}

// Formulário de SOLICITAR (não executar direto) — usado por líder de ETED/
// ministério dentro dos mesmos modais de encaminhar que o DH usa, mas em vez
// de mudar escola/ministério na hora, cria uma service_requests pro DH
// decidir em /pendentes. Precisa de feedback próprio (useTransition) porque,
// diferente da action de encaminhar direto do DH (que faz redirect), essa só
// devolve {success}/{error} — o modal continua aberto até a pessoa ver a
// confirmação.
function SolicitarTransferenciaForm({ action, hiddenFields, destinationField, motivoPlaceholder }: {
  action: (formData: FormData) => Promise<{ error?: string; success?: boolean }>
  hiddenFields: Record<string, string>
  destinationField: ReactNode
  motivoPlaceholder?: string
}) {
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    setError('')
    startTransition(async () => {
      const result = await action(fd)
      if (result?.error) setError(result.error)
      else setDone(true)
    })
  }

  if (done) {
    return (
      <p className="text-sm text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2.5">
        ✓ Solicitação enviada — o DH vai revisar e decidir o encaminhamento.
      </p>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      {Object.entries(hiddenFields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {destinationField}
      <textarea
        name="motivo"
        required
        rows={3}
        placeholder={motivoPlaceholder ?? 'Explique o motivo da transferência — o DH vai ler isso pra decidir'}
        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-amber-300"
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
      <button type="submit" disabled={pending}
        className="w-full text-sm px-3 py-2.5 bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-60 rounded-xl transition-colors font-semibold">
        {pending ? 'Enviando…' : 'Solicitar transferência'}
      </button>
    </form>
  )
}

export function InscricoesList({
  items,
  historico,
  slug,
  orgId,
  initialTab,
  initialEtapa,
  initialVez,
  showTurnFilter,
  hideAlunoTipo,
  amigoRequired,
  linksAluno,
  linksObreiro,
  inviteObreiro,
  openClasses,
  allSchools,
  allMinistries,
  canWrite,
  canWriteEted,
  canWriteObreiro,
  allowedSchoolIds,
  quota,
  initialQuery,
  scope,
  updateStatus,
  recusar,
  aprovar,
  salvarPalavraLider,
  assumirPreInscricaoObreiro,
  disponibilizarFormulario,
  disponibilizarFormularioObreiro,
  editarPreInscricao,
  editarPreInscricaoObreiro,
  marcarRecebidoExternamente,
  marcarRecebidoExternamenteObreiro,
  encaminharParaEscola,
  encaminharParaMinisterio,
  reencaminharObreiro,
  solicitarTransferenciaEscola,
  solicitarTransferenciaObreiro,
}: Props) {
  const searchParams = useSearchParams()
  const inScope = (i: InscricaoItem) => {
    if (!scope) return true
    if (scope.classId) return i.classId === scope.classId
    return (!!i.schoolId && scope.schoolIds.includes(i.schoolId)) || (!!i.ministryId && scope.ministryIds.includes(i.ministryId))
  }
  const scopeClearHref = (() => {
    const p = new URLSearchParams(searchParams.toString())
    p.delete('unidade'); p.delete('turma'); p.delete('highlight')
    const qs = p.toString()
    return `/${slug}/inscricoes${qs ? `?${qs}` : ''}`
  })()
  // ?tab=todas (links antigos, busca global) ou sem tab: abre na trilha do
  // item destacado/buscado; senão em Alunos se houver aluno em andamento.
  const [tab, setTab] = useState(() => {
    if (hideAlunoTipo || ((initialVez === 'dh' || initialVez === 'outros') && initialTab !== 'aluno')) return 'obreiro'
    if (initialTab === 'aluno' || initialTab === 'obreiro') return initialTab
    const hl = searchParams.get('highlight')
    const q = initialQuery.toLowerCase()
    const pool = items.filter(inScope)
    const hit = pool.find(i => i.id === hl) ?? (q ? pool.find(i => i.nome.toLowerCase().includes(q)) : undefined)
    if (hit) return trackOf(hit)
    return pool.some(i => trackOf(i) === 'aluno' && !isFinalizado(i.status)) ? 'aluno' : 'obreiro'
  })
  const [etapa, setEtapa] = useState(initialEtapa)
  const [vezEscolhida, setVez] = useState<Vez>(initialVez)
  const [showLinks, setShowLinks] = useState(false)
  const [query, setQuery] = useState(initialQuery)
  const router = useRouter()
  const account = useAccount()
  const [hasUpdates, setHasUpdates] = useState(false)
  const updatesBaseline = useRef<number | null>(null)

  // Feedback visual instantâneo pra ações que hoje dependem de um
  // round-trip lento ao servidor (recusar, assumir conversa): o item some/
  // muda na hora, e a reconciliação com o servidor acontece em segundo
  // plano. Se os dados do servidor mudarem por qualquer outro motivo, esses
  // estados otimistas ficam obsoletos automaticamente (o item real já reflete
  // a mudança), então não precisam de limpeza manual.
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set())
  const [optimisticAssumedIds, setOptimisticAssumedIds] = useState<Set<string>>(new Set())

  // Sempre que os dados do servidor mudam (router.refresh() ou qualquer
  // server action com revalidatePath), resincroniza o baseline pra não
  // acusar falso positivo depois de uma ação do próprio admin.
  useEffect(() => {
    let cancelled = false
    checkInscricoesUpdates(orgId)
      .then(total => {
        if (cancelled) return
        updatesBaseline.current = total
        setHasUpdates(false)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [items, historico, orgId])

  // Polling leve pra detectar novas inscrições (ex.: pré-inscrição
  // pública enviada enquanto o admin está com a página aberta).
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.hidden || updatesBaseline.current === null) return
      checkInscricoesUpdates(orgId)
        .then(total => {
          if (updatesBaseline.current !== null && total > updatesBaseline.current) {
            setHasUpdates(true)
          }
        })
        .catch(() => {})
    }, 30_000)
    return () => clearInterval(interval)
  }, [orgId])

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>()
    const highlightId = searchParams.get('highlight')
    if (highlightId) initial.add(highlightId)
    for (const item of items) {
      const bg = item.bgCheckSummary
      if (bg && (bg.reprovados > 0 || bg.flagged > 0)) initial.add(item.id)
    }
    return initial
  })

  // Rola até o card vindo de ?highlight= (ex. "Candidatos em andamento" do
  // Quadro de Obreiros).
  const highlightOnLoad = useRef(searchParams.get('highlight'))
  useEffect(() => {
    if (highlightOnLoad.current) document.getElementById(`item-${highlightOnLoad.current}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  function toggleExpanded(id: string) {
    setExpandedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const canWriteItem = (item: InscricaoItem) => {
    if (canWrite) return true
    if (canWriteEted && item.schoolId && allowedSchoolIds?.includes(item.schoolId)) return true
    return false
  }

  const visibleItems = items.filter(i => !hiddenIds.has(i.id) && inScope(i))
  // Em aluno, quem decide é a escola: só há a vez da hospitalidade.
  const vezOptions: Vez[] = !showTurnFilter ? ['todas']
    : tab === 'aluno' ? ['hospitalidade', 'todas'] : ['dh', 'hospitalidade', 'outros', 'todas']
  const vez = vezOptions.includes(vezEscolhida) ? vezEscolhida : 'todas'
  const vezCount = (v: Vez) => visibleItems.filter(i => matchesTipo(i, tab) && matchesEtapa(i, 'todas') && matchesVez(i, v)).length
  const showVez = showTurnFilter && (tab === 'obreiro' || vez !== 'todas' || vezCount('hospitalidade') > 0)
  const tabEtapaFiltered = visibleItems.filter(i => matchesTipo(i, tab)
    && (vez === 'todas' ? matchesEtapa(i, etapa) : matchesVez(i, vez)))
  const filtered = tabEtapaFiltered.filter(i =>
    !query ||
    i.nome.toLowerCase().includes(query.toLowerCase()) ||
    (i.email ?? '').toLowerCase().includes(query.toLowerCase())
  )

  const currentLinks = tab === 'aluno' ? linksAluno : tab === 'obreiro' ? linksObreiro : null
  const visibleTipoTabs = hideAlunoTipo ? TIPO_TABS.filter(t => t.key !== 'aluno') : TIPO_TABS

  // Agrupa por escola (ou, na falta de escola, por ministério — obreiro pode
  // estar vinculado a um ou outro) e, dentro de cada grupo, por turma — uma
  // escola pode ter mais de uma turma aberta ao mesmo tempo, e misturar tudo
  // numa lista só dificultava enxergar de onde vem cada inscrição.
  const groups = (() => {
    const map = new Map<string, { label: string; items: InscricaoItem[] }>()
    for (const item of filtered) {
      const key = item.schoolId ? `escola:${item.schoolId}` : item.ministryId ? `ministerio:${item.ministryId}` : 'outro'
      const label = (item.schoolId || item.ministryId) ? (item.escola ?? '—') : 'Sem escola/ministério vinculado'
      if (!map.has(key)) map.set(key, { label, items: [] })
      map.get(key)!.items.push(item)
    }
    return Array.from(map.entries())
      .map(([key, { label, items }]) => ({ key, label, items }))
      .sort((a, b) => (a.key === 'outro' ? 1 : b.key === 'outro' ? -1 : a.label.localeCompare(b.label, 'pt-BR')))
  })()

  function turmaSubgroups(groupItems: InscricaoItem[]) {
    const map = new Map<string, { label: string; items: InscricaoItem[] }>()
    const semTurma: InscricaoItem[] = []
    for (const item of groupItems) {
      if (item.classId && item.turma) {
        if (!map.has(item.classId)) map.set(item.classId, { label: item.turma, items: [] })
        map.get(item.classId)!.items.push(item)
      } else {
        semTurma.push(item)
      }
    }
    const subgroups = Array.from(map.entries())
      .map(([key, { label, items }]) => ({ key, label, items }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
    return { subgroups, semTurma }
  }

  return (
    <div className="space-y-4">
      {scope && <ScopeChip label={scope.label} backHref={scope.backHref} clearHref={scopeClearHref} clearLabel="Ver todas" />}
      {/* Tabs: tipo de pessoa (quem) — some se só houver um tipo possível (ex: líder de ministério só vê obreiros) */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {visibleTipoTabs.length > 1 && (
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl overflow-x-auto scrollbar-none">
          {visibleTipoTabs.map(t => {
            const count = visibleItems.filter(i => matchesTipo(i, t.key) && matchesEtapa(i, vez === 'todas' ? etapa : 'todas')).length
            return (
              <button key={t.key} type="button" onClick={() => setTab(t.key)}
                className={`px-4 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                  tab === t.key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {t.label}
                {count > 0 && (
                  <span className={`text-xs font-bold px-1.5 py-0.5 rounded-full ${
                    tab === t.key ? 'bg-brand-100 text-brand-700' : 'bg-gray-200 text-gray-500'
                  }`}>{count}</span>
                )}
              </button>
            )
          })}
        </div>
        )}
      </div>

      {/* De quem é a vez: o primeiro corte, para abrir só no que precisa de ação */}
      {showVez && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="De quem é a vez">
          {vezOptions.map(v => (
            <button key={v} type="button" aria-pressed={vez === v} onClick={() => setVez(v)}
              className={`min-h-11 rounded-xl border px-4 text-sm font-semibold transition-colors ${vez === v
                ? v === 'dh' ? 'border-amber-300 bg-amber-100 text-amber-900' : 'border-brand-300 bg-brand-50 text-brand-700'
                : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}>
              {VEZ_LABEL[v]} ({vezCount(v)})
            </button>
          ))}
        </div>
      )}

      {tab === 'obreiro' && vez === 'todas' && inviteObreiro}

      {/* Chips: etapa do processo (onde) */}
      {vez === 'todas' && <div className="flex gap-1.5 overflow-x-auto scrollbar-none">
        {ETAPA_TABS.map(e => {
          const count = visibleItems.filter(i => matchesTipo(i, tab) && matchesEtapa(i, e.key)).length
          return (
            <button key={e.key} type="button" onClick={() => setEtapa(e.key)}
              className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors border flex items-center gap-1 ${
                etapa === e.key
                  ? 'bg-brand-50 border-brand-200 text-brand-700'
                  : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'
              }`}
            >
              {e.label}
              {count > 0 && <span className="opacity-70">{count}</span>}
            </button>
          )
        })}
      </div>}

      {/* Links públicos de inscrição — escondidos atrás de um botão, para não poluir a tela */}
      {currentLinks && vez === 'todas' && (
        <div>
          <button type="button" onClick={() => setShowLinks(s => !s)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-800"
          >
            <Link2 className="size-3.5" />
            {tab === 'aluno' ? 'Link de pré-inscrição pública' : 'Links para servir / ministérios'}
            <ChevronDown className={`size-3.5 transition-transform ${showLinks ? 'rotate-180' : ''}`} />
          </button>
          {showLinks && (
            <div className="mt-2 space-y-3">
              {currentLinks}
            </div>
          )}
        </div>
      )}

      {/* Search */}
      <div className="relative w-full sm:w-80">
        <Search
          size={14}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
          aria-hidden
        />
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Buscar por nome ou e-mail…"
          className="pl-8 pr-3 py-2 text-sm border border-gray-200 rounded-lg bg-white w-full focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent"
        />
      </div>

      {hasUpdates && (
        <button
          type="button"
          onClick={() => { setHasUpdates(false); router.refresh() }}
          className="w-full flex items-center justify-center gap-2 text-sm font-semibold text-brand-700 bg-brand-50 border border-brand-200 rounded-lg py-2.5 hover:bg-brand-100 transition-colors"
        >
          <RefreshCw className="size-4" />
          Novas inscrições disponíveis — toque para atualizar
        </button>
      )}

      {/* Lista */}
      {!filtered.length && vez !== 'todas' && !query ? (
        <EmptyState icon={ClipboardList}
          title={vez === 'dh' ? 'Nada esperando o DH agora' : vez === 'hospitalidade' ? 'Nada esperando a hospitalidade' : 'Ninguém mais precisa responder agora'}
          description={vez === 'dh' ? 'Quando alguém enviar o formulário ou uma recomendação for respondida, aparece aqui.' : 'Veja as outras inscrições em andamento.'}
          cta={{ label: 'Ver todas', onClick: () => setVez('todas') }} />
      ) : !filtered.length ? (
        <div className="bg-white rounded-xl border border-dashed border-gray-300 p-10 text-center">
          <ClipboardList className="size-8 mx-auto mb-3 text-gray-300" />
          <p className="text-gray-400 text-sm">
            {query
              ? `Nenhum resultado para "${query}".`
              : 'Nenhuma inscrição encontrada.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(group => {
            const { subgroups, semTurma } = turmaSubgroups(group.items)
            const hasSubgroups = subgroups.length > 0
            const renderItem = (item: InscricaoItem) => {
            // Assumir conversa já implica em início de contato — reflete isso
            // na hora, antes mesmo do servidor confirmar (ver assumirPreInscricaoObreiro).
            const effectiveStatus = item.tipo === 'pre_inscricao_obreiro' && item.status === 'pendente' && optimisticAssumedIds.has(item.id)
              ? 'em_contato'
              : item.status
            const statusInfo = item.tipo === 'pre_inscricao_obreiro' && effectiveStatus === 'pendente'
              ? { label: 'Aguardando contato', color: 'bg-yellow-100 text-yellow-700' }
              : STATUS_CONFIG[effectiveStatus] ?? { label: effectiveStatus, color: 'bg-gray-100 text-gray-500' }
            const urgency    = urgencyBadge(item.diasAberto)
            const finalizado = isFinalizado(effectiveStatus)
            const canEditStatus = item.tipo === 'pre_inscricao_obreiro' ? canWriteObreiro : canWriteItem(item)
            const statusOptions: { value: string; label: string }[] =
              effectiveStatus !== 'pendente' ? [] :
              item.tipo === 'aluno' ? [{ value: 'em_contato', label: 'Em contato' }, { value: 'em_analise', label: 'Em análise' }] :
              (item.tipo === 'pre_inscricao' || item.tipo === 'pre_inscricao_obreiro') ? [{ value: 'em_contato', label: 'Em contato' }] :
              []
            const whatsapp   = item.phone ? `https://wa.me/${item.phone.replace(/\D/g, '')}` : null
            const bg         = item.bgCheckSummary
            const bgConcern  = !!bg && (bg.reprovados > 0 || bg.flagged > 0)
            const bgPending  = !!bg && !bgConcern && bg.pendentes > 0

            const isObreiroTrack = item.tipo === 'obreiro' || item.tipo === 'pre_inscricao_obreiro'
            const isAlunoTrack = item.tipo === 'pre_inscricao'
            const stepperStages = isObreiroTrack ? obreiroStages(item, amigoRequired) : isAlunoTrack ? alunoStages(item) : null
            const stepperCurrent = stepperStages?.find(s => s.status === 'current')?.label
            // "Detalhes →" já cai na seção da etapa atual (ex. antecedentes), não no topo.
            const stageAnchor = isObreiroTrack && stepperCurrent ? OBREIRO_STAGE_ANCHOR[stepperCurrent] ?? '' : ''
            const stepperHref = isObreiroTrack && item.staffApplicationId
              ? `/${slug}/inscricoes/formulario-obreiro/${item.staffApplicationId}${stageAnchor}`
              : isAlunoTrack && item.applicationId
              ? `/${slug}/inscricoes/formulario/${item.applicationId}`
              : undefined
            // A pill de status só sobra útil quando ainda é o dropdown editável
            // (fase de contato inicial) — depois disso o stepper já conta a
            // mesma história com mais precisão, então a pill estática vira
            // informação repetida.
            const showStatusPill = !stepperStages || (canEditStatus && statusOptions.length > 0 && !finalizado)
            const currentStageLabel = stepperStages?.find(s => s.status === 'current')?.label ?? null

            const isOpen = expandedIds.has(item.id)
            return (
              <div
                key={`${item.tipo}-${item.id}`}
                id={`item-${item.id}`}
                className={`bg-white rounded-xl border border-l-4 transition-opacity scroll-mt-20 ${finalizado ? 'opacity-60' : ''} ${finalizado ? 'border-l-gray-200' : urgencyBorderColor(item.diasAberto)}`}
              >
                {/* Cabeçalho compacto — sempre visível, clique expande/recolhe */}
                <div className="flex items-start gap-3 p-4">
                  <div className="flex-1 min-w-0 cursor-pointer" onClick={() => toggleExpanded(item.id)}>
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${item.tipoColor}`}>{item.tipoLabel}</span>
                      {!finalizado && (
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full tabular-nums ${urgency.color}`}>{urgency.label}</span>
                      )}
                      {!finalizado && item.diasNaEtapaAtual < item.diasAberto && (
                        <span className="text-xs text-gray-400 tabular-nums" title="Tempo total vs. tempo nesta etapa">
                          {item.diasAberto}d no total · {item.diasNaEtapaAtual}d nesta etapa
                        </span>
                      )}
                      {canEditStatus && statusOptions.length > 0 && !finalizado ? (
                        <span onClick={e => e.stopPropagation()}>
                          <StatusDropdown item={item} label={statusInfo.label} color={statusInfo.color} options={statusOptions} updateStatus={updateStatus} />
                        </span>
                      ) : showStatusPill ? (
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${statusInfo.color}`}>{statusInfo.label}</span>
                      ) : null}
                      {item.tipo === 'pre_inscricao_obreiro' && item.ministryId && (item.assumedByName || optimisticAssumedIds.has(item.id)) && (
                        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                          Assumido pelo DH — {item.assumedByName ?? account?.name ?? 'você'}
                        </span>
                      )}
                      {item.tipo === 'pre_inscricao_obreiro' && item.createdByName && (
                        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-violet-50 text-violet-700">
                          🔗 {item.viaInviteLink ? 'Link de convite' : 'Convite direto'} — {item.createdByName}
                        </span>
                      )}
                      {bgConcern && (
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">⚠ Antecedentes</span>
                      )}
                    </div>
                    <p className="font-semibold text-gray-900">{item.nome}</p>
                    {item.waitlist && (
                      <p className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">⏳ Lista de espera</p>
                    )}
                    {item.familyGroup && (
                      <p className="mt-0.5 inline-flex flex-wrap items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                        👨‍👩‍👧 {FAMILY_ROLE_LABEL[item.familyGroup.role] ?? 'Familiar'}
                        {item.familyGroup.role === 'responsavel'
                          ? ` · inscrição de família (${item.familyGroup.size} pessoas)`
                          : ` · família de ${item.familyGroup.responsavelNome}`}
                      </p>
                    )}
                    {(item.email || item.phone) && (
                      <p className="text-sm text-gray-500 mt-0.5">
                        {item.email}{item.email && item.phone ? ' · ' : ''}{item.phone}
                      </p>
                    )}
                    {stepperStages && (
                      <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                        <PipelineStepper stages={stepperStages} href={stepperHref} size="md" />
                        {canWriteObreiro && isObreiroTrack && !finalizado && !item.hasFormData && item.staffApplicationId && item.email && (
                          <span onClick={e => e.stopPropagation()}>
                            <ReenviarEmailButton slug={slug} orgId={orgId} applicationId={item.staffApplicationId} />
                          </span>
                        )}
                      </div>
                    )}
                    {item.turn && !finalizado && (
                      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-xs">
                        {item.turn.dh.map(a => (
                          <Link key={a.text} href={a.href} onClick={e => e.stopPropagation()}
                            className="inline-flex min-h-7 items-center rounded-full bg-amber-100 px-2.5 font-semibold text-amber-900 hover:bg-amber-200">
                            DH: {a.text} →
                          </Link>
                        ))}
                        {(item.turn.hospitalidade || item.turn.outros.length > 0) && (
                          <span className="text-gray-600">
                            Aguardando: {[item.turn.hospitalidade && 'hospitalidade responder', ...item.turn.outros].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </div>
                    )}
                    {isAlunoTrack && alunoShowRecomendacoes(item) && (
                      <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                        {(['pastor', 'amigo'] as const).map(tipo => {
                          const ref = refLabel(item.refSummary?.[tipo])
                          return (
                            <span key={tipo} className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full whitespace-nowrap ${ref.color}`}>
                              {tipo === 'pastor' ? 'Pastor' : 'Amigo'}: {ref.text}
                            </span>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!finalizado && canWriteItem(item) && item.tipo === 'pre_inscricao' && (
                      <EditarPreInscricaoButton
                        item={{ id: item.id, full_name: item.nome, email: item.email, phone: item.phone, message: item.mensagem, classId: item.classId }}
                        openClasses={openClasses}
                        editarAction={editarPreInscricao}
                        iconOnly
                      />
                    )}
                    {!finalizado && canWriteObreiro && item.tipo === 'pre_inscricao_obreiro' && (
                      <EditarPreInscricaoObreiroButton
                        item={{ id: item.id, full_name: item.nome, email: item.email, phone: item.phone, message: item.mensagem, ministryId: item.ministryId ?? null, schoolId: item.schoolId }}
                        ministries={allMinistries}
                        schools={allSchools}
                        editarAction={editarPreInscricaoObreiro}
                        iconOnly
                      />
                    )}
                    {!finalizado && item.email && (
                      <Tooltip label="Enviar e-mail">
                        <a
                          href={`mailto:${item.email}?subject=Sua inscrição - ${item.escola ?? 'Organização'}&body=Olá ${item.nome},%0A%0A`}
                          className="p-1.5 border border-gray-200 text-gray-500 hover:bg-gray-50 rounded-lg transition-colors"
                          aria-label="Enviar e-mail"
                        >
                          <Mail className="size-4" />
                        </a>
                      </Tooltip>
                    )}
                    {!finalizado && whatsapp && (
                      <Tooltip label="WhatsApp">
                        <a
                          href={whatsapp}
                          target="_blank"
                          rel="noopener noreferrer"
                          suppressHydrationWarning
                          className="p-1.5 border border-green-200 text-green-700 hover:bg-green-50 rounded-lg transition-colors"
                          aria-label="WhatsApp"
                        >
                          <MessageCircle className="size-4" />
                        </a>
                      </Tooltip>
                    )}
                    <Tooltip label={isOpen ? 'Recolher' : 'Ver detalhes e ações'}>
                      <button
                        type="button"
                        onClick={() => toggleExpanded(item.id)}
                        className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-50 hover:text-gray-600 transition-colors"
                        aria-label={isOpen ? 'Recolher' : 'Ver detalhes e ações'}
                      >
                        <ChevronDown className={`size-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                      </button>
                    </Tooltip>
                  </div>
                </div>

                {/* Corpo expansível — detalhes e ações */}
                {isOpen && (
                <div className="px-4 pb-4 border-t border-gray-50 pt-3 space-y-1.5">
                    {(item.escola || item.turma) ? (
                      <p className="text-xs text-gray-400 mt-0.5">
                        {item.escola}{item.turma ? ` · ${item.turma}` : ''}
                      </p>
                    ) : (item.tipo === 'pre_inscricao' && !item.schoolId) || (item.tipo === 'pre_inscricao_obreiro' && !item.ministryId) ? (
                      <p className="text-xs text-blue-600 font-medium mt-0.5 bg-blue-50 inline-block px-1.5 py-0.5 rounded">
                        Sem preferência — aguardando encaminhamento
                      </p>
                    ) : null}
                    {item.mensagem && (
                      <p className="text-xs text-gray-500 mt-1.5 italic border-l-2 border-gray-200 pl-2 line-clamp-2">
                        &ldquo;{item.mensagem}&rdquo;
                      </p>
                    )}
                    {item.notes && (
                      <p className="text-xs text-gray-400 mt-1 bg-gray-50 px-2 py-1 rounded">Obs: {item.notes}</p>
                    )}
                    {item.studentRequest && (
                      <div className={`text-xs mt-1.5 px-2 py-1.5 rounded border ${
                        item.studentRequest.opinion === 'recomendo' ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : item.studentRequest.opinion === 'nao_recomendo' ? 'bg-red-50 border-red-200 text-red-800'
                        : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                        <p>
                          <span className="font-semibold">Parecer do líder{item.studentRequest.schoolName ? ` da ${item.studentRequest.schoolName}` : ''}: {item.studentRequest.opinionLabel}</span>
                          {item.studentRequest.leaderName ? ` — ${item.studentRequest.leaderName}` : ''}
                          {item.studentRequest.className ? ` · turma ${item.studentRequest.className}` : ''}
                        </p>
                        {item.studentRequest.comment && <p className="mt-0.5 whitespace-pre-line">{item.studentRequest.comment}</p>}
                      </div>
                    )}
                    {/* Formulário preenchido, links de recomendação etc. — só em Detalhes (link do stepper) */}
                    <p className="text-xs text-gray-500 mt-1.5">
                      {new Date(item.criadoEm).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}
                    </p>

                  {!finalizado && (
                    <div className="grid grid-cols-2 gap-1.5 pt-1">

                      {canWriteItem(item) && item.tipo === 'pre_inscricao' && !item.applicationId && (
                        <div className="col-span-2">
                          <MarcarRecebidoExternoButton
                            interestFormId={item.id}
                            externoAction={marcarRecebidoExternamente}
                          />
                        </div>
                      )}
                      {canWriteObreiro && item.tipo === 'pre_inscricao_obreiro' && !item.staffApplicationId && !item.hasFormData && (
                        <div className="col-span-2">
                          <MarcarRecebidoExternoButton
                            interestFormId={item.id}
                            externoAction={marcarRecebidoExternamenteObreiro}
                          />
                        </div>
                      )}

                      {canWriteObreiro && item.tipo === 'obreiro' && !finalizado && (
                        <details className="col-span-2 text-xs">
                          <summary className="cursor-pointer text-gray-400 select-none py-1">Mais ações</summary>
                          <div className="mt-1.5 space-y-1.5">
                            <div>
                              <ActionModalButton label="Palavra sobre receber este obreiro" tone="blue">
                                <form action={salvarPalavraLider} className="space-y-2">
                                  <input type="hidden" name="id" value={item.id} />
                                  <textarea
                                    name="leader_word"
                                    rows={3}
                                    placeholder="A palavra que Deus deu sobre receber esta pessoa, se houver..."
                                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-300"
                                  />
                                  <label className="flex items-start gap-2 text-sm text-gray-600">
                                    <input type="checkbox" name="leader_word_shared" className="mt-0.5" />
                                    Enviar esta palavra ao obreiro, se for aceito
                                  </label>
                                  <SubmitButton className="w-full text-sm px-3 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-xl transition-colors font-semibold">
                                    Salvar palavra
                                  </SubmitButton>
                                </form>
                              </ActionModalButton>
                            </div>
                            {canWriteObreiro && (
                              <div className="border-t border-gray-100 pt-1.5">
                                <ActionModalButton label={canWrite ? 'Encaminhar para outro ministério/escola' : 'Solicitar transferência de ministério/escola'}>
                                  {canWrite ? (
                                    <form action={reencaminharObreiro} className="space-y-2">
                                      <input type="hidden" name="staff_application_id" value={item.id} />
                                      <select name="destination" required defaultValue="" className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-violet-300">
                                        <option value="" disabled>Selecione o destino</option>
                                        {allMinistries.length > 0 && (
                                          <optgroup label="Ministérios">
                                            {allMinistries.map(m => <option key={m.id} value={`ministry:${m.id}`}>{m.name}</option>)}
                                          </optgroup>
                                        )}
                                        {allSchools.length > 0 && (
                                          <optgroup label="Escolas">
                                            {allSchools.map(s => <option key={s.id} value={`school:${s.id}`}>{s.name}</option>)}
                                          </optgroup>
                                        )}
                                      </select>
                                      <p className="text-xs text-amber-700">Confira se pendências de hospedagem/antecedentes ligadas ao vínculo atual ainda fazem sentido depois de mudar.</p>
                                      <SubmitButton className="w-full text-sm px-3 py-2.5 bg-violet-600 text-white hover:bg-violet-700 rounded-xl transition-colors font-semibold">
                                        Encaminhar
                                      </SubmitButton>
                                    </form>
                                  ) : (
                                    <SolicitarTransferenciaForm
                                      action={solicitarTransferenciaObreiro}
                                      hiddenFields={{ staff_application_id: item.id }}
                                      destinationField={
                                        <select name="destination" required defaultValue="" className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-amber-300">
                                          <option value="" disabled>Transferir para qual ministério ou escola?</option>
                                          {allMinistries.length > 0 && (
                                            <optgroup label="Ministérios">
                                              {allMinistries.map(m => <option key={m.id} value={`ministry:${m.id}`}>{m.name}</option>)}
                                            </optgroup>
                                          )}
                                          {allSchools.length > 0 && (
                                            <optgroup label="Escolas">
                                              {allSchools.map(s => <option key={s.id} value={`school:${s.id}`}>{s.name}</option>)}
                                            </optgroup>
                                          )}
                                        </select>
                                      }
                                    />
                                  )}
                                </ActionModalButton>
                              </div>
                            )}
                          </div>
                        </details>
                      )}
                      {canWriteObreiro && item.tipo === 'obreiro' && !finalizado && item.staffApplicationId && !item.hospedagemResolved && !item.hospedagemSkipped && (
                        item.hospedagemStatus ? (
                          <div className="col-span-2 rounded-lg border border-blue-200 bg-blue-50 p-2.5">
                            <p className="text-xs font-semibold text-blue-800">
                              ✓ Chegada em {new Date(item.hospedagemArrivalDate! + 'T00:00:00').toLocaleDateString('pt-BR')} — aguardando confirmação da hospitalidade
                            </p>
                            {item.candidateArrivalDate && item.candidateArrivalDate !== item.hospedagemArrivalDate && (
                              <p className="text-xs font-semibold text-red-700 mt-1">
                                ⚠ Diferente do que {item.nome} informou no formulário ({new Date(item.candidateArrivalDate + 'T00:00:00').toLocaleDateString('pt-BR')}) — avise sobre a mudança.
                              </p>
                            )}
                            <details className="text-xs mt-1">
                              <summary className="cursor-pointer text-blue-600 select-none">Alterar data</summary>
                              <DataChegadaField
                                slug={slug}
                                organizationId={orgId}
                                ministryId={item.ministryId ?? null}
                                staffApplicationId={item.staffApplicationId}
                                guestName={item.nome}
                                guestType="obreiro"
                                prefillDate={item.hospedagemArrivalDate}
                                prefillDeparture={item.hospedagemDepartureDate}
                                submitLabel="Atualizar"
                                action={solicitarHospedagemObreiro}
                              />
                            </details>
                          </div>
                        ) : item.candidateArrivalDate ? (
                          <div className="col-span-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5">
                            <p className="text-xs font-bold text-amber-900">
                              ⏳ {item.nome} indicou chegada em {new Date(item.candidateArrivalDate + 'T00:00:00').toLocaleDateString('pt-BR')} — revise e envie para a hospitalidade
                            </p>
                            <DataChegadaField
                              slug={slug}
                              organizationId={orgId}
                              ministryId={item.ministryId ?? null}
                              staffApplicationId={item.staffApplicationId}
                              guestName={item.nome}
                              guestType="obreiro"
                              prefillDate={item.candidateArrivalDate}
                              hint="Confirme (ou ajuste) a data antes de avisar a hospitalidade."
                              action={solicitarHospedagemObreiro}
                            />
                          </div>
                        ) : (
                          <InformarChegadaButton
                            slug={slug}
                            organizationId={orgId}
                            ministryId={item.ministryId ?? null}
                            staffApplicationId={item.staffApplicationId}
                            guestName={item.nome}
                            guestType="obreiro"
                            action={solicitarHospedagemObreiro}
                          />
                        )
                      )}
                      {canWrite && item.tipo === 'pre_inscricao_obreiro' && item.ministryId && !item.assumedByName && !optimisticAssumedIds.has(item.id) && !finalizado && (
                        <form action={assumirPreInscricaoObreiro}>
                          <input type="hidden" name="id" value={item.id} />
                          <input type="hidden" name="org_id" value={orgId} />
                          <AssumirConversaButton
                            onClick={() => setOptimisticAssumedIds(prev => new Set(prev).add(item.id))}
                          />
                        </form>
                      )}

                      {item.tipo === 'pre_inscricao' && item.schoolId && (
                        <div className="col-span-2">
                          {item.applicationId ? null : canWriteItem(item) ? (
                            <DisponibilizarFormularioButton
                              interestFormId={item.id}
                              slug={slug}
                              schoolId={item.schoolId}
                              candidateName={item.nome}
                              action={disponibilizarFormulario}
                              emailDisabled={quota.exceeded}
                              emailDisabledReason={
                                quota.dailyExceeded
                                  ? 'Limite diário de e-mails atingido (100/dia). O link ainda pode ser copiado.'
                                  : 'Limite mensal de e-mails atingido (3.000/mês). O link ainda pode ser copiado.'
                              }
                            />
                          ) : null}
                        </div>
                      )}

                      {canWriteObreiro && item.tipo === 'pre_inscricao_obreiro' && !item.staffApplicationId && (
                        <div className="col-span-2">
                          <DisponibilizarFormularioButton
                            interestFormId={item.id}
                            slug={slug}
                            schoolId="__obreiro__"
                            candidateName={item.nome}
                            action={disponibilizarFormularioObreiro}
                            emailDisabled={false}
                            label="Enviar formulário de obreiro por e-mail"
                          />
                        </div>
                      )}

                      <div className="col-span-2 h-px bg-gray-100" />

                      {(canWrite || canWriteEted) && item.tipo === 'pre_inscricao' && (
                        <ActionModalButton label={
                          canWrite
                            ? (item.schoolId ? 'Encaminhar para outra escola' : 'Sem preferência — encaminhar para escola')
                            : 'Solicitar transferência de escola'
                        }>
                          {canWrite ? (
                            <form action={encaminharParaEscola} className="space-y-2">
                              <input type="hidden" name="interest_id" value={item.id} />
                              {item.applicationId && (
                                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                                  ⚠ Já existe um formulário enviado pra {item.escola ?? 'a escola atual'} — ele não será apagado, mas fica vinculado a ela. Envie um novo formulário pra escola nova depois de encaminhar.
                                </p>
                              )}
                              <select name="school_id" required defaultValue="" className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-300">
                                <option value="" disabled>Encaminhar para qual escola?</option>
                                {allSchools.filter(s => s.id !== item.schoolId).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                              </select>
                              <SubmitButton className="w-full text-sm px-3 py-2.5 bg-blue-600 text-white hover:bg-blue-700 rounded-xl transition-colors font-semibold">
                                Encaminhar para escola
                              </SubmitButton>
                            </form>
                          ) : (
                            <SolicitarTransferenciaForm
                              action={solicitarTransferenciaEscola}
                              hiddenFields={{ interest_id: item.id }}
                              destinationField={
                                <select name="school_id" required defaultValue="" className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-amber-300">
                                  <option value="" disabled>Transferir para qual escola?</option>
                                  {allSchools.filter(s => s.id !== item.schoolId).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                </select>
                              }
                            />
                          )}
                        </ActionModalButton>
                      )}
                      {canWriteObreiro && item.tipo === 'pre_inscricao_obreiro' && (
                        <ActionModalButton label={
                          canWrite
                            ? ((item.ministryId || item.schoolId) ? 'Encaminhar para outro ministério/escola' : 'Sem preferência — encaminhar')
                            : 'Solicitar transferência de ministério/escola'
                        }>
                          {canWrite ? (
                            <form action={encaminharParaMinisterio} className="space-y-2">
                              <input type="hidden" name="interest_id" value={item.id} />
                              <select name="destination" required defaultValue="" className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-violet-300">
                                <option value="" disabled>Encaminhar para qual ministério ou escola?</option>
                                {allMinistries.length > 0 && (
                                  <optgroup label="Ministérios">
                                    {allMinistries.map(m => <option key={m.id} value={`ministry:${m.id}`}>{m.name}</option>)}
                                  </optgroup>
                                )}
                                {allSchools.length > 0 && (
                                  <optgroup label="Escolas">
                                    {allSchools.map(s => <option key={s.id} value={`school:${s.id}`}>{s.name}</option>)}
                                  </optgroup>
                                )}
                              </select>
                              <SubmitButton className="w-full text-sm px-3 py-2.5 bg-violet-600 text-white hover:bg-violet-700 rounded-xl transition-colors font-semibold">
                                Encaminhar
                              </SubmitButton>
                            </form>
                          ) : (
                            <SolicitarTransferenciaForm
                              action={solicitarTransferenciaObreiro}
                              hiddenFields={{ interest_id: item.id }}
                              destinationField={
                                <select name="destination" required defaultValue="" className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-amber-300">
                                  <option value="" disabled>Transferir para qual ministério ou escola?</option>
                                  {allMinistries.length > 0 && (
                                    <optgroup label="Ministérios">
                                      {allMinistries.map(m => <option key={m.id} value={`ministry:${m.id}`}>{m.name}</option>)}
                                    </optgroup>
                                  )}
                                  {allSchools.length > 0 && (
                                    <optgroup label="Escolas">
                                      {allSchools.map(s => <option key={s.id} value={`school:${s.id}`}>{s.name}</option>)}
                                    </optgroup>
                                  )}
                                </select>
                              }
                            />
                          )}
                        </ActionModalButton>
                      )}

                      {canWriteItem(item) && item.tipo === 'pre_inscricao' && item.applicationId && !finalizado && !item.hospedagemResolved
                        && (!item.familyGroup || item.familyGroup.role === 'responsavel') && (
                        item.hospedagemStatus ? (
                          <div className="col-span-2 rounded-lg border border-blue-200 bg-blue-50 p-2.5">
                            <p className="text-xs font-semibold text-blue-800">
                              ✓ Chegada em {new Date(item.hospedagemArrivalDate! + 'T00:00:00').toLocaleDateString('pt-BR')} — aguardando confirmação da hospitalidade
                            </p>
                            {item.candidateArrivalDate && item.candidateArrivalDate !== item.hospedagemArrivalDate && (
                              <p className="text-xs font-semibold text-red-700 mt-1">
                                ⚠ Diferente do que {item.nome} informou no formulário ({new Date(item.candidateArrivalDate + 'T00:00:00').toLocaleDateString('pt-BR')}) — avise sobre a mudança.
                              </p>
                            )}
                            <details className="text-xs mt-1">
                              <summary className="cursor-pointer text-blue-600 select-none">Alterar data</summary>
                              <DataChegadaField
                                slug={slug}
                                organizationId={orgId}
                                ministryId={null}
                                staffApplicationId={item.applicationId}
                                guestName={hospedagemGuestName(item)}
                                guestType="aluno"
                                prefillDate={item.hospedagemArrivalDate}
                                prefillDeparture={item.hospedagemDepartureDate}
                                submitLabel="Atualizar"
                                action={solicitarHospedagemAluno}
                              />
                            </details>
                          </div>
                        ) : item.candidateArrivalDate ? (
                          <div className="col-span-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5">
                            <p className="text-xs font-bold text-amber-900">
                              ⏳ {item.nome} indicou chegada em {new Date(item.candidateArrivalDate + 'T00:00:00').toLocaleDateString('pt-BR')} — revise e envie para a hospitalidade
                            </p>
                            <DataChegadaField
                              slug={slug}
                              organizationId={orgId}
                              ministryId={null}
                              staffApplicationId={item.applicationId}
                              guestName={hospedagemGuestName(item)}
                              guestType="aluno"
                              prefillDate={item.candidateArrivalDate}
                              prefillDeparture={item.candidateDepartureDate}
                              hint="Confirme (ou ajuste) a data antes de avisar a hospitalidade."
                              action={solicitarHospedagemAluno}
                            />
                          </div>
                        ) : item.applicationId ? (
                          <InformarChegadaButton
                            slug={slug}
                            organizationId={orgId}
                            ministryId={null}
                            staffApplicationId={item.applicationId}
                            guestName={hospedagemGuestName(item)}
                            guestType="aluno"
                            action={solicitarHospedagemAluno}
                          />
                        ) : null
                      )}
                      {canWriteItem(item) && (item.status === 'pendente' || item.status === 'em_contato' || item.status === 'formulario_enviado' || item.status === 'em_analise') && item.tipo !== 'obreiro' && item.tipo !== 'pre_inscricao_obreiro' && (() => {
                        const formularioPreenchido = item.tipo !== 'pre_inscricao' || !!item.applicationId
                        return (
                          <form action={formularioPreenchido ? aprovar : undefined} className="col-span-2 space-y-1.5">
                            <input type="hidden" name="id" value={item.id} />
                            <input type="hidden" name="tipo" value={item.tipo} />
                            <input type="hidden" name="email" value={item.email ?? ''} />
                            <input type="hidden" name="person_id" value={item.personId ?? ''} />
                            <input type="hidden" name="org_id" value={orgId} />
                            {item.familyGroup?.role === 'responsavel' && item.familyGroup.size > 1 && (
                              <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
                                <input type="checkbox" name="approve_group" defaultChecked className="mt-0.5" />
                                Aceitar também os familiares: {item.familyGroup.otherNames.join(', ')}
                              </label>
                            )}
                            <select
                              name="class_id"
                              defaultValue={item.classId ?? ''}
                              required
                              disabled={!formularioPreenchido}
                              className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-brand-400 ${formularioPreenchido ? 'border-gray-200 bg-white text-gray-700' : 'border-gray-100 bg-gray-50 text-gray-400 cursor-not-allowed'}`}
                            >
                              <option value="" disabled>Selecione a turma ETED</option>
                              {openClasses.map(c => (
                                <option key={c.id} value={c.id}>
                                  {c.schoolName ?? 'ETED'} · {c.name}
                                  {c.starts_at ? ` · ${new Date(c.starts_at).toLocaleDateString('pt-BR')}` : ''}
                                </option>
                              ))}
                            </select>
                            {formularioPreenchido && (
                              <details className="text-xs">
                                <summary className="cursor-pointer text-gray-500 select-none">Palavra para o aluno (opcional)</summary>
                                <div className="mt-1.5 space-y-1.5">
                                  <textarea
                                    name="decision_note"
                                    rows={2}
                                    placeholder="Uma palavra de boas-vindas ou orientação, se desejar..."
                                    className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-700"
                                  />
                                  <label className="flex items-start gap-2 text-gray-600">
                                    <input type="checkbox" name="decision_note_shared" className="mt-0.5" />
                                    Enviar esta mensagem ao aluno junto com o e-mail de aceite
                                  </label>
                                </div>
                              </details>
                            )}
                            {item.financeSummary && (item.financeSummary.pendingCount > 0 || item.financeSummary.overdueCount > 0) && (
                              <PersonFinanceBadge summary={item.financeSummary} />
                            )}
                            {formularioPreenchido && item.financeSummary && (item.financeSummary.pendingCount > 0 || item.financeSummary.overdueCount > 0) ? (
                              <FinancePendingConfirmButton
                                action={aprovar}
                                financeSummary={item.financeSummary}
                                personName={item.nome}
                                className="w-full text-xs px-3 py-2 rounded-lg font-semibold transition-colors bg-green-50 text-green-700 hover:bg-green-100"
                              >
                                ✓ Aceitar {participantNoun(item.schoolType, { lowercase: true })}
                              </FinancePendingConfirmButton>
                            ) : (
                              <AceitarAlunoButton formularioPreenchido={formularioPreenchido} noun={participantNoun(item.schoolType, { lowercase: true })} />
                            )}
                          </form>
                        )
                      })()}
                      {item.tipo === 'obreiro' && currentStageLabel === 'Verificação de antecedentes' && canWrite && item.staffApplicationId && (
                        <div className="col-span-2 rounded-lg border border-gray-200 bg-white p-3">
                          <p className="text-xs font-semibold text-gray-700 mb-2">Verificação de antecedentes — etapa atual</p>
                          <BackgroundChecksSection
                            checks={item.backgroundChecks ?? []}
                            organizationId={orgId}
                            slug={slug}
                            staffApplicationId={item.staffApplicationId}
                            personId={item.personId}
                            readOnly={false}
                          />
                        </div>
                      )}
                      {item.tipo === 'obreiro' && currentStageLabel === 'Aprovado' && canWrite && item.personId && (
                        <>
                          {bgConcern && (
                            <div className="col-span-2 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-800">
                              ⚠ Verificação de antecedentes reprovada ou sinalizada como preocupante — revise em{' '}
                              {item.staffApplicationId && (
                                <Link href={`/${slug}/inscricoes/formulario-obreiro/${item.staffApplicationId}#antecedentes`} className="underline font-semibold">
                                  ver formulário
                                </Link>
                              )}{' '}antes de finalizar.
                            </div>
                          )}
                          {bgPending && (
                            <div className="col-span-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
                              Verificação de antecedentes: {bg!.total - bg!.pendentes} de {bg!.total} concluídas.{' '}
                              {item.staffApplicationId && (
                                <Link href={`/${slug}/inscricoes/formulario-obreiro/${item.staffApplicationId}#antecedentes`} className="underline font-semibold">
                                  Dar OK ou comentar cada verificação →
                                </Link>
                              )}
                            </div>
                          )}
                          {/* Aprovação só pela tela da candidatura: lá tem a confirmação
                              e a justificativa obrigatória de cada pendência. */}
                          {item.staffApplicationId && (
                            <Link href={`/${slug}/inscricoes/formulario-obreiro/${item.staffApplicationId}?aprovar=1`}
                              className="col-span-2 block w-full text-center text-xs px-3 py-2 border rounded-lg transition-colors font-medium bg-green-50 border-green-200 text-green-700 hover:bg-green-100">
                              Revisar e aprovar →
                            </Link>
                          )}
                        </>
                      )}
                      {((item.tipo === 'pre_inscricao_obreiro' || item.tipo === 'obreiro') ? canWriteObreiro : canWriteItem(item)) && (
                        <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5">
                          <RecusarModal
                            id={item.id}
                            tipo={item.tipo}
                            familyMembers={item.familyGroup?.role === 'responsavel' ? item.familyGroup.size - 1 : 0}
                            action={recusar}
                            onOptimisticRemove={id => setHiddenIds(prev => new Set(prev).add(id))}
                            onOptimisticRestore={id => setHiddenIds(prev => { const next = new Set(prev); next.delete(id); return next })}
                          />
                          <ExcluirModal id={item.id} tipo={item.tipo} action={recusar} />
                        </div>
                      )}
                    </div>
                  )}

                  {finalizado && <div className="text-xs text-gray-500">concluído</div>}
                </div>
                )}
              </div>
            )
            }
            return (
              <details key={group.key} className="group/escola" open>
                <summary className="cursor-pointer flex items-center gap-2 py-1.5 select-none list-none">
                  <span className="text-gray-400 transition-transform group-open/escola:rotate-90">▶</span>
                  <span className="text-sm font-bold text-gray-800">{group.label}</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">{group.items.length}</span>
                </summary>
                <div className="pl-4 sm:pl-5 mt-2 space-y-4 border-l-2 border-gray-100">
                  {hasSubgroups ? (
                    <>
                      {subgroups.map(sg => (
                        <details key={sg.key} className="group/turma" open>
                          <summary className="cursor-pointer flex items-center gap-2 py-1 select-none list-none">
                            <span className="text-gray-300 transition-transform group-open/turma:rotate-90 text-xs">▶</span>
                            <span className="text-xs font-semibold text-gray-600">{sg.label}</span>
                            <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-gray-50 text-gray-400">{sg.items.length}</span>
                          </summary>
                          <div className="mt-1.5 space-y-3">
                            {sg.items.map(renderItem)}
                          </div>
                        </details>
                      ))}
                      {semTurma.length > 0 && (
                        <details className="group/turma" open>
                          <summary className="cursor-pointer flex items-center gap-2 py-1 select-none list-none">
                            <span className="text-gray-300 transition-transform group-open/turma:rotate-90 text-xs">▶</span>
                            <span className="text-xs font-semibold text-gray-600">Outras inscrições</span>
                            <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-gray-50 text-gray-400">{semTurma.length}</span>
                          </summary>
                          <div className="mt-1.5 space-y-3">
                            {semTurma.map(renderItem)}
                          </div>
                        </details>
                      )}
                    </>
                  ) : (
                    <div className="space-y-3">{group.items.map(renderItem)}</div>
                  )}
                </div>
              </details>
            )
          })}
        </div>
      )}

      {/* Histórico de Recusas */}
      {historico.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer flex items-center gap-2 py-2 text-sm font-semibold text-gray-500 hover:text-gray-700 select-none list-none">
            <span className="transition-transform group-open:rotate-90">▶</span>
            Histórico de recusas e exclusões ({historico.length})
          </summary>
          <div className="mt-3 bg-white rounded-xl border border-gray-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Nome</th>
                  <th className="hidden sm:table-cell text-left px-4 py-3 font-medium text-gray-600">Tipo</th>
                  <th className="hidden md:table-cell text-left px-4 py-3 font-medium text-gray-600">Escola</th>
                  <th className="hidden lg:table-cell text-left px-4 py-3 font-medium text-gray-600">Registrado por</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Motivo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {historico.map(h => (
                  <tr key={`hist-${h.id}`} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900 flex items-center gap-1.5">
                        {h.nome}
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${h.status === 'excluido' ? 'bg-gray-100 text-gray-500' : 'bg-red-50 text-red-600'}`}>
                          {h.status === 'excluido' ? 'Excluído' : 'Recusado'}
                        </span>
                      </p>
                      <p className="text-xs text-gray-400">
                        {new Date(h.criadoEm).toLocaleDateString('pt-BR')} → {new Date(h.recusadoEm).toLocaleDateString('pt-BR')}
                      </p>
                    </td>
                    <td className="hidden sm:table-cell px-4 py-3 text-xs text-gray-500">{h.tipo}</td>
                    <td className="hidden md:table-cell px-4 py-3 text-xs text-gray-500">{h.escola ?? '—'}</td>
                    <td className="hidden lg:table-cell px-4 py-3 text-xs text-gray-500">{h.recusadoPor ?? '—'}</td>
                    <td className="px-4 py-3 text-xs text-gray-600 max-w-xs">
                      <p className="line-clamp-2" title={h.motivo}>{h.motivo}</p>
                      <p className="mt-1 text-[11px] text-gray-400 lg:hidden">
                        Registrado por: {h.recusadoPor ?? '—'}
                      </p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  )
}
