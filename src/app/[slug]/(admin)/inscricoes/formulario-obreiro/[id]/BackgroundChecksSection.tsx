'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Copy, Check, ExternalLink } from 'lucide-react'
import { usePendingAction } from '@/hooks/usePendingAction'
import { updateBackgroundCheck, addBackgroundCheck, criarChecklistPadrao } from './actions'
import { defaultBackgroundCheckTypes } from '@/lib/background-checks/defaults'
import { daysUntil, expiryUrgency, expiryLabel, EXPIRY_URGENCY_STYLE } from '@/lib/background-checks/expiry'
import { formatCpf } from '@/lib/school/eventForm'

export type BackgroundCheck = {
  id: string
  check_type: string
  country: string | null
  status: string
  issued_at: string | null
  expires_at: string | null
  notes: string | null
  flagged_concern: boolean
}

const CHECK_TYPE_LABELS: Record<string, string> = {
  pf_federal: 'Certidão de Antecedentes Criminais — Polícia Federal (BR)',
  ssp_estadual: 'Certidão Estadual — SSP/Polícia Civil (BR)',
  police_clearance_estrangeiro: 'Police Clearance — certidão de antecedentes do país',
  autodeclaracao_conduta: 'Autodeclaração de conduta',
  referencia_conduta_menores: 'Checagem de referência — conduta com menores',
  outro: 'Outro',
}

const STATUS_OPTIONS = [
  { value: 'pendente', label: 'Pendente' },
  { value: 'solicitado', label: 'Solicitado' },
  { value: 'em_analise', label: 'Em análise' },
  { value: 'aprovado', label: 'Aprovado' },
  { value: 'reprovado', label: 'Reprovado' },
  { value: 'nao_aplicavel', label: 'Não aplicável' },
]

const STATUS_COLORS: Record<string, string> = {
  pendente: 'bg-yellow-100 text-yellow-700',
  solicitado: 'bg-blue-100 text-blue-700',
  em_analise: 'bg-yellow-100 text-yellow-700',
  aprovado: 'bg-green-100 text-green-700',
  reprovado: 'bg-red-100 text-red-700',
  nao_aplicavel: 'bg-gray-100 text-gray-500',
}

/** Dados do formulário que os sites das certidões pedem. */
export type BackgroundCheckCandidate = {
  nome: string | null
  cpf: string | null
  dataNascimento: string | null // aaaa-mm-dd
  rg: string | null
  passaporte: string | null
  nacionalidade: string | null
  isBrasileiro: boolean
  paisesResidencia: string | null // estrangeiro: países onde morou nos últimos 5 anos
  nomeMae: string | null
  nomeMaeOrigem: string | null // null = a própria pessoa respondeu no formulário
  maeNaoConsta: boolean // a pessoa disse que o registro de nascimento não tem nome da mãe
  cidade: string | null
  estado: string | null
}

type ConsultaLink = { label: string; href: string }

// Páginas oficiais e gratuitas de cada certidão brasileira. O site da
// estadual (SSP/Polícia Civil) muda de endereço por estado: em vez de um
// link fixo que quebra, vai uma busca já filtrada pela UF em sites gov.br.
function consultaLinksFor(checkType: string, candidate: BackgroundCheckCandidate | undefined): ConsultaLink[] {
  if (!candidate) return []
  // Cada país tem o seu órgão e o seu jeito de emitir: o governo britânico
  // mantém um guia oficial, país por país, de como pedir a certidão.
  if (checkType === 'police_clearance_estrangeiro') {
    return [
      { label: 'Como tirar em cada país (guia oficial)', href: 'https://www.gov.uk/government/publications/criminal-records-checks-for-overseas-applicants' },
    ]
  }
  // A da PF também vale para estrangeiro que morou no Brasil.
  if (checkType === 'pf_federal') {
    return [
      { label: 'Emitir na PF', href: 'https://www.gov.br/pt-br/servicos/emitir-certidao-de-antecedentes-criminais' },
      { label: 'Validar certidão', href: 'https://servicos.pf.gov.br/epol-sinic-publico/validar-cac/' },
    ]
  }
  if (checkType === 'ssp_estadual' && candidate.isBrasileiro) {
    const uf = candidate.estado?.trim()
    const q = `atestado de antecedentes criminais Polícia Civil ${uf ?? ''} site:gov.br`.replace(/\s+/g, ' ')
    return [
      { label: uf ? `Buscar site da Polícia Civil (${uf})` : 'Buscar site da Polícia Civil do estado', href: `https://www.google.com/search?q=${encodeURIComponent(q)}` },
    ]
  }
  return []
}

// Mensagem da PF "Dados (nome, nome da mãe ou data de nascimento) não conferem
// com o CPF informado": ela confere com o cadastro do CPF na Receita.
const PF_DICA = 'Se a PF disser que os dados não conferem com o CPF: nome, nome da mãe e nascimento precisam estar iguais ao cadastro do CPF (como no RG). Se a página ficar parada, recarregue e tente de novo.'

const MANDADOS_LINK: ConsultaLink = { label: 'Mandados de prisão (CNJ)', href: 'https://portalbnmp.cnj.jus.br/' }

// Com o SISGO instalado no celular (app da tela inicial), um link com
// target=_blank abre num navegador por cima do app, e fechar ele perde a
// página. Para dar pra alternar entre o SISGO e o site da certidão, o link
// sai para o navegador de verdade: Safari no iPhone, Chrome no Android.
function externalHref(url: string): string {
  if (typeof window === 'undefined') return url
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (!standalone) return url
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/.test(ua)) return url.replace(/^https:\/\//, 'x-safari-https://')
  if (/Android/.test(ua)) {
    const u = new URL(url)
    return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`
  }
  return url
}

function ConsultaLinks({ links }: { links: ConsultaLink[] }) {
  if (links.length === 0) return null
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {links.map(l => (
        <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer"
          onClick={e => {
            const href = externalHref(l.href)
            if (href !== l.href) { e.preventDefault(); window.location.href = href }
          }}
          className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline">
          {l.label}
          <ExternalLink className="size-3" aria-hidden />
        </a>
      ))}
    </span>
  )
}

function CopyField({ label, display, copyValue }: { label: string; display: string | null; copyValue?: string | null }) {
  const [copied, setCopied] = useState(false)
  const value = copyValue ?? display
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[10px] uppercase tracking-wide text-gray-400">{label}</span>
      {display ? (
        <span className="flex items-center gap-1 min-w-0">
          <span className="text-xs font-medium text-gray-800 truncate">{display}</span>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(value ?? '')
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              } catch { /* navegador sem permissão de cópia */ }
            }}
            title={copied ? 'Copiado' : `Copiar ${label.toLowerCase()}`}
            aria-label={`Copiar ${label.toLowerCase()}`}
            className="shrink-0 p-0.5 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-200"
          >
            {copied ? <Check className="size-3 text-green-600" aria-hidden /> : <Copy className="size-3" aria-hidden />}
          </button>
        </span>
      ) : (
        <span className="text-xs text-gray-400">não informado</span>
      )}
    </div>
  )
}

function CandidateDataBox({ candidate }: { candidate: BackgroundCheckCandidate }) {
  const cpfDigits = candidate.cpf?.replace(/\D/g, '') || null
  const nascimento = candidate.dataNascimento
    ? candidate.dataNascimento.slice(0, 10).split('-').reverse().join('/')
    : null
  const moraEm = [candidate.cidade, candidate.estado].filter(Boolean).join(' / ') || null
  return (
    <div className="mb-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
      <p className="text-xs font-semibold text-gray-700 mb-2">Dados para a consulta</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2">
        <div className="col-span-2">
          <CopyField label="Nome completo" display={candidate.nome} />
        </div>
        {candidate.isBrasileiro && (
          <CopyField label="CPF" display={cpfDigits ? formatCpf(cpfDigits) : null} copyValue={cpfDigits} />
        )}
        <CopyField label="Nascimento" display={nascimento} />
        {!candidate.isBrasileiro && <CopyField label="Passaporte" display={candidate.passaporte} />}
        {!candidate.isBrasileiro && (
          <div className="col-span-2">
            <CopyField label="Países onde morou (5 anos)" display={candidate.paisesResidencia} />
          </div>
        )}
        {candidate.isBrasileiro && <div className="col-span-2">
          {candidate.maeNaoConsta ? (
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] uppercase tracking-wide text-gray-400">Nome da mãe</span>
              <span className="text-xs text-gray-700">
                Não consta no registro de nascimento (informado pela pessoa). Na PF, deixe em &quot;Não&quot; ao lado de Nome da mãe.
              </span>
            </div>
          ) : (
            <>
              <CopyField label="Nome da mãe" display={candidate.nomeMae} />
              {(candidate.nomeMaeOrigem || !candidate.nomeMae) && (
                <span className="text-[10px] text-gray-400">
                  {candidate.nomeMae
                    ? `Veio ${candidate.nomeMaeOrigem}: confira com a pessoa.`
                    : 'Não informado no formulário. A PF exige: peça à pessoa.'}
                </span>
              )}
            </>
          )}
        </div>}
        {candidate.isBrasileiro && <CopyField label="RG" display={candidate.rg} />}
        {candidate.isBrasileiro && <CopyField label="Passaporte" display={candidate.passaporte} />}
        <CopyField label="Nacionalidade" display={candidate.nacionalidade} />
        <CopyField label="Mora em" display={moraEm} copyValue={candidate.estado} />
      </div>
      <div className="mt-2.5 pt-2 border-t border-gray-200">
        <ConsultaLinks links={[MANDADOS_LINK]} />
      </div>
    </div>
  )
}

type Props = {
  checks: BackgroundCheck[]
  candidate?: BackgroundCheckCandidate
  organizationId: string
  slug: string
  staffApplicationId: string
  personId: string | null
  readOnly: boolean
}

function CheckRow({ check, candidate, organizationId, slug, staffApplicationId, readOnly }: {
  check: BackgroundCheck
  candidate?: BackgroundCheckCandidate
  organizationId: string
  slug: string
  staffApplicationId: string
  readOnly: boolean
}) {
  const [status, setStatus] = useState(check.status)
  const [notes, setNotes] = useState(check.notes ?? '')
  const [issuedAt, setIssuedAt] = useState(check.issued_at ?? '')
  const [expiresAt, setExpiresAt] = useState(check.expires_at ?? '')
  const [flagged, setFlagged] = useState(check.flagged_concern)
  const { isPending, run } = usePendingAction()
  const router = useRouter()

  const links = readOnly ? [] : consultaLinksFor(check.check_type, candidate)
  const daysLeft = expiresAt ? daysUntil(expiresAt) : null
  const urgency = daysLeft !== null ? expiryUrgency(daysLeft) : null

  // Aceita overrides pra poder salvar imediatamente no onChange do status
  // (o state ainda não teria o valor novo aplicado no mesmo tick).
  function persist(overrides?: Partial<{ status: string; issuedAt: string; expiresAt: string; notes: string; flagged: boolean }>) {
    const payload = {
      id: check.id,
      organizationId,
      slug,
      staffApplicationId,
      status: overrides?.status ?? status,
      notes: overrides?.notes ?? notes,
      issuedAt: overrides?.issuedAt ?? issuedAt,
      expiresAt: overrides?.expiresAt ?? expiresAt,
      flaggedConcern: overrides?.flagged ?? flagged,
    }
    // Só status e "preocupante" mudam a etapa/selo do card: recarregar a tela
    // inteira a cada data ou observação salva deixava tudo lento à toa.
    const affectsStage = overrides?.status !== undefined || overrides?.flagged !== undefined
    run(true, async () => {
      await updateBackgroundCheck(payload)
      if (affectsStage) router.refresh()
    })
  }

  return (
    <div className={`py-3 border-b border-gray-50 last:border-0 ${flagged ? 'border-l-2 border-l-red-400 pl-3 -ml-3' : ''}`}>
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <p className="text-sm font-medium text-gray-800">
          {CHECK_TYPE_LABELS[check.check_type] ?? check.check_type}
          {check.country && <span className="text-gray-400 font-normal"> — {check.country}</span>}
        </p>
        <div className="flex items-center gap-2">
          {urgency && urgency !== 'ok' && (
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${EXPIRY_URGENCY_STYLE[urgency]}`}>
              {expiryLabel(daysLeft as number, urgency)}
            </span>
          )}
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_COLORS[status] ?? 'bg-gray-100 text-gray-500'}`}>
            {STATUS_OPTIONS.find(o => o.value === status)?.label ?? status}
          </span>
        </div>
      </div>

      {links.length > 0 && (
        <div className="mb-2">
          <ConsultaLinks links={links} />
          {check.check_type === 'pf_federal' && <p className="mt-1 text-[11px] text-gray-400">{PF_DICA}</p>}
        </div>
      )}

      {readOnly ? (
        notes && <p className="text-xs text-gray-500 whitespace-pre-wrap">{notes}</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
          <div className="col-span-2 sm:col-span-1 flex flex-col gap-0.5">
            <span className="text-[10px] uppercase tracking-wide text-gray-400">Status</span>
            <select
              value={status}
              onChange={e => {
                const newStatus = e.target.value
                const newIssuedAt = (newStatus === 'aprovado' && !issuedAt)
                  ? new Date().toISOString().slice(0, 10)
                  : issuedAt
                setStatus(newStatus)
                if (newIssuedAt !== issuedAt) setIssuedAt(newIssuedAt)
                persist({ status: newStatus, issuedAt: newIssuedAt })
              }}
              className="rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-700"
            >
              {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] uppercase tracking-wide text-gray-400">Emissão</span>
            <input
              type="date" value={issuedAt} onChange={e => {
                const value = e.target.value
                setIssuedAt(value)
                persist({ issuedAt: value })
              }}
              title="Data de emissão"
              className="rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-700"
            />
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] uppercase tracking-wide text-gray-400">Validade</span>
            <input
              type="date" value={expiresAt} onChange={e => {
                const value = e.target.value
                setExpiresAt(value)
                persist({ expiresAt: value })
              }}
              title="Data de validade"
              className="rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-700"
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs text-red-700 whitespace-nowrap">
            <input type="checkbox" checked={flagged} onChange={e => {
              const newFlagged = e.target.checked
              setFlagged(newFlagged)
              persist({ flagged: newFlagged })
            }} />
            Preocupante
          </label>
          <textarea
            value={notes} onChange={e => setNotes(e.target.value)}
            onBlur={e => {
              if (e.target.value !== (check.notes ?? '')) persist({ notes: e.target.value })
            }}
            placeholder="Observação do DH"
            rows={2}
            className="col-span-2 sm:col-span-3 rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-700"
          />
          {isPending && (
            <p className="col-span-2 sm:col-span-4 text-[11px] text-gray-400">Salvando…</p>
          )}
        </div>
      )}
    </div>
  )
}

export default function BackgroundChecksSection({ checks, candidate, organizationId, slug, staffApplicationId, personId, readOnly }: Props) {
  const [items, setItems] = useState(checks)
  const [adding, setAdding] = useState(false)
  const [newCountry, setNewCountry] = useState('')
  const [isPending, startTransition] = useTransition()
  const [isSeeding, startSeeding] = useTransition()
  const [seedError, setSeedError] = useState<string | null>(null)

  function addOutro() {
    startTransition(async () => {
      const created = await addBackgroundCheck({
        organizationId, slug, staffApplicationId, personId,
        checkType: 'outro',
        country: newCountry,
      })
      setItems(prev => [...prev, created])
      setAdding(false)
      setNewCountry('')
    })
  }

  function seedDefaults() {
    setSeedError(null)
    startSeeding(async () => {
      try {
        // A action já revalida e a resposta dela traz a tela atualizada: um
        // router.refresh() aqui só faria o mesmo trabalho duas vezes.
        const created = await criarChecklistPadrao({ organizationId, slug, staffApplicationId })
        setItems(prev => [...prev, ...created])
      } catch {
        setSeedError('Não foi possível criar a lista agora. Tente de novo.')
      }
    })
  }

  return (
    <div>
      {!readOnly && candidate && <CandidateDataBox candidate={candidate} />}
      {items.length === 0 && (readOnly ? (
        <p className="text-xs text-gray-400 py-2">Nenhuma verificação registrada ainda.</p>
      ) : (
        <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-3">
          <p className="text-xs text-gray-600">
            Nenhuma verificação criada ainda. A lista padrão tem:{' '}
            {defaultBackgroundCheckTypes(true).map(t => CHECK_TYPE_LABELS[t]?.split(' — ')[0] ?? t).join(', ')}
            {' '}(estrangeiro: uma Police Clearance de cada país onde morou nos últimos 5 anos, no lugar das certidões brasileiras).
          </p>
          <button
            type="button"
            onClick={seedDefaults}
            disabled={isSeeding}
            className="mt-2 inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-gray-900 text-white font-medium hover:bg-gray-800 disabled:opacity-60"
          >
            {isSeeding && <Loader2 className="size-3 animate-spin" aria-hidden />}
            {isSeeding ? 'Criando…' : 'Criar lista de verificações'}
          </button>
          {seedError && <p className="mt-1.5 text-xs text-red-600">{seedError}</p>}
        </div>
      ))}
      {items.map(check => (
        <CheckRow
          key={check.id}
          check={check}
          candidate={candidate}
          organizationId={organizationId}
          slug={slug}
          staffApplicationId={staffApplicationId}
          readOnly={readOnly}
        />
      ))}
      {!readOnly && (
        <div className="pt-3">
          {adding ? (
            <div className="flex items-center gap-2">
              <input
                value={newCountry} onChange={e => setNewCountry(e.target.value)}
                placeholder="Observação (ex.: certidão de justiça estadual/federal)"
                className="flex-1 rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-700"
              />
              <button type="button" onClick={addOutro} disabled={isPending} className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-50">
                {isPending && <Loader2 className="size-3 animate-spin" aria-hidden />}
                {isPending ? 'Adicionando…' : 'Adicionar'}
              </button>
              <button type="button" onClick={() => setAdding(false)} className="text-xs px-3 py-1.5 rounded-lg text-gray-500 hover:bg-gray-50">
                Cancelar
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setAdding(true)} className="text-xs text-gray-500 hover:text-gray-700 underline">
              + Adicionar outra verificação
            </button>
          )}
        </div>
      )}
    </div>
  )
}
