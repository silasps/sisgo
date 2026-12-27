'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, ExternalLink, Paperclip } from 'lucide-react'
import { usePendingAction } from '@/hooks/usePendingAction'
import { updateBackgroundCheck, addBackgroundCheck, criarChecklistPadrao, enviarCertidaoAntecedentes, linkCertidaoAntecedentes, salvarNumeroCertidao } from './actions'
import { defaultBackgroundCheckTypes } from '@/lib/background-checks/defaults'
import { CHECK_TYPE_LABELS, checkTypeShortLabel, requiresDocument, formatFileSize, sortChecks } from '@/lib/background-checks/documents'
import { prepareDocumentForUpload } from '@/lib/files/compressDocument'
import { DocumentPreview } from '@/components/ui/DocumentPreview'
import { CopyField } from '@/components/ui/CopyField'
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
  // Certidão anexada (migration 196). As URLs só vêm assinadas onde a tela
  // já mostra a miniatura; sem elas, o clique busca o link na hora.
  document_path?: string | null
  document_name?: string | null
  document_mime?: string | null
  document_size?: number | null
  document_url?: string | null
  document_thumb_url?: string | null
  document_code?: string | null // nº da certidão (migration 201)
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
  /** A pessoa marcou no formulário que precisa de ajuda do DH para tirar o atestado da PF (o que ela contou). */
  pedidoAjudaPf?: string | null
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
      { label: 'Validar certidão', href: PF_VALIDAR_URL },
    ]
  }
  // BNMP: a busca pede nome, nome da mãe, estado e município (do "Dados para
  // a consulta"). O resultado sai com "Imprimir" → salvar em PDF.
  if (checkType === 'bnmp_mandados') {
    return [
      { label: 'Pesquisar no BNMP', href: 'https://portalbnmp.cnj.jus.br/' },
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
const PF_VALIDAR_URL = 'https://servicos.pf.gov.br/epol-sinic-publico/validar-cac/'

const PF_DICA = 'Se a PF disser que os dados não conferem com o CPF: nome, nome da mãe e nascimento precisam estar iguais ao cadastro do CPF (como no RG). Se a página ficar parada, recarregue e tente de novo.'

const BNMP_DICA = 'No resultado da pesquisa, use "Imprimir" e salve como PDF (ou tire uma foto da tela) e anexe aqui.'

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

function CandidateDataBox({ candidate, showMandadosLink }: { candidate: BackgroundCheckCandidate; showMandadosLink: boolean }) {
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
      {/* Com a verificação de mandados na lista (logo abaixo), o link fica nela. */}
      {showMandadosLink && (
        <div className="mt-2.5 pt-2 border-t border-gray-200">
          <ConsultaLinks links={[MANDADOS_LINK]} />
        </div>
      )}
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

// Nº do atestado da PF: lido do PDF ao anexar (lib/background-checks/
// certidaoCode). Fica para copiar e colar no "Validar certidão". Foto ou PDF
// escaneado não têm texto: aí o DH digita uma vez.
function CertidaoCodeField({ code, readOnly, onSave }: {
  code: string | null
  readOnly: boolean
  onSave: (value: string) => Promise<boolean>
}) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(code ?? '')
  const [saving, startSaving] = useTransition()

  if (editing || (!code && !readOnly)) {
    return (
      <div className="mt-2">
        <span className="text-[10px] uppercase tracking-wide text-gray-400">Nº da certidão</span>
        {!code && !editing && (
          <span className="block text-[11px] text-gray-500">Não deu para ler do arquivo (foto ou PDF escaneado). Digite o número que aparece no canto da certidão.</span>
        )}
        <div className="mt-1 flex items-center gap-1.5">
          <input
            value={value}
            onChange={e => setValue(e.target.value.replace(/\D/g, '').slice(0, 20))}
            inputMode="numeric"
            placeholder="Ex.: 238595812026"
            aria-label="Número da certidão"
            className="w-40 rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-700"
          />
          <button
            type="button"
            disabled={saving || !value}
            onClick={() => startSaving(async () => { if (await onSave(value)) setEditing(false) })}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-60"
          >
            {saving && <Loader2 className="size-3 animate-spin" aria-hidden />}
            {saving ? 'Salvando…' : 'Salvar'}
          </button>
          {editing && (
            <button type="button" onClick={() => { setEditing(false); setValue(code ?? '') }}
              className="min-h-[32px] rounded-lg px-2 py-1.5 text-xs text-gray-500 hover:bg-gray-50">
              Cancelar
            </button>
          )}
        </div>
      </div>
    )
  }
  if (!code) return null
  return (
    <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
      <CopyField label="Nº da certidão" display={code} />
      <ConsultaLinks links={[{ label: 'Validar na PF', href: PF_VALIDAR_URL }]} />
      {!readOnly && (
        <button type="button" onClick={() => { setValue(code); setEditing(true) }}
          className="text-[11px] text-gray-500 underline hover:text-gray-700">
          corrigir
        </button>
      )}
    </div>
  )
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
  const [doc, setDoc] = useState({
    has: !!check.document_path,
    name: check.document_name ?? null,
    mime: check.document_mime ?? null,
    size: check.document_size ?? null,
    url: check.document_url ?? null,
    thumbUrl: check.document_thumb_url ?? null,
  })
  const [docCode, setDocCode] = useState(check.document_code || null)
  const [uploadStep, setUploadStep] = useState<null | 'reduzindo' | 'enviando'>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const { isPending, run } = usePendingAction()
  const router = useRouter()
  const needsDoc = requiresDocument(check.check_type)
  const approvedWithoutDoc = needsDoc && status === 'aprovado' && !doc.has

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0]
    e.target.value = ''
    if (!picked) return
    try {
      setUploadStep('reduzindo')
      const prepared = await prepareDocumentForUpload(picked).catch(() => null)
      if (!prepared) {
        toast.error('Não deu para abrir esse arquivo. Envie a certidão em PDF ou foto (JPG ou PNG).')
        return
      }
      setUploadStep('enviando')
      const fd = new FormData()
      fd.set('check_id', check.id)
      fd.set('organization_id', organizationId)
      fd.set('file', prepared.file)
      if (prepared.thumb) fd.set('thumb', new File([prepared.thumb], 'miniatura', { type: prepared.thumb.type }))
      fd.set('original_size', String(prepared.originalSize))
      const res = await enviarCertidaoAntecedentes(fd)
      if ('error' in res) { toast.error(res.error); return }
      const d = res.document
      setDoc({ has: true, name: d.document_name, mime: d.document_mime, size: d.document_size, url: d.document_url, thumbUrl: d.document_thumb_url })
      setDocCode(d.document_code)
      if (d.issued_at && !issuedAt) setIssuedAt(d.issued_at)
      if (d.expires_at && !expiresAt) setExpiresAt(d.expires_at)
      const reduced = prepared.originalSize > d.document_size
      toast.success(reduced
        ? `Certidão anexada (${formatFileSize(prepared.originalSize)} → ${formatFileSize(d.document_size)}).`
        : 'Certidão anexada.')
    } catch {
      toast.error('Não foi possível enviar a certidão. Tente de novo.')
    } finally {
      setUploadStep(null)
    }
  }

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
      try {
        await updateBackgroundCheck(payload)
      } catch {
        toast.error(payload.status === 'aprovado' && needsDoc
          ? 'Anexe a certidão antes de marcar como aprovado.'
          : 'Não foi possível salvar. Tente de novo.')
        setStatus(check.status)
        return
      }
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
          {check.check_type === 'bnmp_mandados' && <p className="mt-1 text-[11px] text-gray-400">{BNMP_DICA}</p>}
        </div>
      )}

      {(doc.has || !readOnly) && (
        <div className="mb-2 flex items-start gap-3">
          {doc.has && (doc.url || doc.thumbUrl || !readOnly) ? (
            <DocumentPreview
              label={`${checkTypeShortLabel(check.check_type)}${check.country ? ` — ${check.country}` : ''}`}
              mime={doc.mime}
              url={doc.url}
              thumbUrl={doc.thumbUrl}
              fileName={doc.name}
              loadUrls={() => linkCertidaoAntecedentes({ organizationId, checkId: check.id })}
            />
          ) : null}
          <div className="min-w-0 flex-1 text-xs">
            {doc.has ? (
              <p className="text-gray-700">
                <span className="font-medium">Certidão anexada</span>
                {doc.name && <span className="block truncate text-gray-500">{doc.name}{doc.size ? ` · ${formatFileSize(doc.size)}` : ''}</span>}
                {(doc.url || doc.thumbUrl || !readOnly) && <span className="block text-gray-500">Clique na miniatura para ampliar.</span>}
              </p>
            ) : null}
            {doc.has && check.check_type === 'pf_federal' ? (
              <CertidaoCodeField
                code={docCode}
                readOnly={readOnly}
                onSave={async value => {
                  const res = await salvarNumeroCertidao({ organizationId, checkId: check.id, code: value })
                  if ('error' in res) { toast.error(res.error); return false }
                  setDocCode(res.code)
                  return true
                }}
              />
            ) : needsDoc && !readOnly ? (
              <p className={approvedWithoutDoc ? 'text-amber-800' : 'text-gray-600'}>
                <span className="font-medium">{approvedWithoutDoc ? 'Aprovada sem a certidão anexada.' : 'Certidão obrigatória.'}</span>{' '}
                Anexe o arquivo tirado no site do órgão (PDF ou foto) para marcar como aprovado.
              </p>
            ) : null}
            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={uploadStep !== null}
                  className={`mt-1.5 inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium disabled:opacity-70 ${
                    doc.has ? 'border border-gray-200 text-gray-700 hover:bg-gray-50' : needsDoc ? 'bg-gray-900 text-white hover:bg-gray-800' : 'border border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {uploadStep ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Paperclip className="size-3.5" aria-hidden />}
                  {uploadStep === 'reduzindo' ? 'Reduzindo o arquivo…'
                    : uploadStep === 'enviando' ? 'Enviando…'
                    : doc.has ? 'Trocar arquivo' : needsDoc ? 'Anexar certidão' : 'Anexar arquivo (opcional)'}
                </button>
                <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" onChange={handleFile} />
              </>
            )}
          </div>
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
              {STATUS_OPTIONS.map(o => {
                const blocked = o.value === 'aprovado' && needsDoc && !doc.has && status !== 'aprovado'
                return (
                  <option key={o.value} value={o.value} disabled={blocked}>
                    {blocked ? 'Aprovado (anexe a certidão)' : o.label}
                  </option>
                )
              })}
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
      {!readOnly && candidate?.pedidoAjudaPf && items.some(c => c.check_type === 'pf_federal' && !c.document_path) && (
        <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <p className="font-semibold">A pessoa pediu ajuda do DH para tirar o atestado da PF</p>
          <p className="mt-0.5 whitespace-pre-line">&ldquo;{candidate.pedidoAjudaPf}&rdquo;</p>
          <p className="mt-1 text-amber-800">Fale com ela para resolver juntos, ou tire o atestado com os dados abaixo e anexe na linha da PF.</p>
        </div>
      )}
      {!readOnly && candidate && <CandidateDataBox candidate={candidate} showMandadosLink={!items.some(c => c.check_type === 'bnmp_mandados')} />}
      {!readOnly && items.length > 0 && (
        <p className="mb-1 text-[11px] text-gray-500">
          As certidões só ficam como Aprovado com o arquivo anexado. Não conseguiu tirar agora? Deixe como Pendente, com uma
          observação, e siga o processo: a aprovação do obreiro pede uma justificativa, e a falta fica como pendência no
          cadastro da pessoa até a certidão ser anexada.
        </p>
      )}
      {items.length === 0 && (readOnly ? (
        <p className="text-xs text-gray-400 py-2">Nenhuma verificação registrada ainda.</p>
      ) : (
        <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-3">
          <p className="text-xs text-gray-600">
            Nenhuma verificação criada ainda. A lista padrão tem:{' '}
            {defaultBackgroundCheckTypes(true).map(checkTypeShortLabel).join(', ')}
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
      {sortChecks(items).map(check => (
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
