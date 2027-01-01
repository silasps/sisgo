'use client'

import { useRef, useState, useEffect, useContext, createContext } from 'react'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { HeartHandshake, Camera, IdCard, FileText, KeyRound, Copy, Check, LogOut, ExternalLink } from 'lucide-react'
import { withSection } from '@/lib/staff/referenceContact'
import { salvarSecaoObreiro, salvarSecaoObreiroComArquivos, enviarFormularioObreiro, gerarLinkReferenciaObreiro, irParaSecaoObreiro } from './actions'

const SECTIONS_COM_ARQUIVO = new Set([3, 7, 10])
import { InternationalPhoneField } from '@/components/ui/InternationalPhoneField'
import { MaskedInput, useMask } from '@/components/ui/MaskedInput'
import { FileInputField } from '@/components/ui/FileInputField'
import { PhotoFramingGuide } from '@/components/ui/PhotoFramingGuide'
import { LangSwitcher } from '@/components/ui/LangSwitcher'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { SearchableSelectModal } from '@/components/ui/SearchableSelectModal'
import { getStaffFormDict, normalizeStaffLang, tStaff, ptDict } from '@/lib/i18n/staff-forms'
import type { StaffFormDict, StaffLang } from '@/lib/i18n/staff-forms'
import { splitSchoolEntry, type InstitutionSchoolEntry } from '@/lib/staff/splitSchools'
import { orgShortName } from '@/lib/orgShortName'
import { DocumentsToSign } from '@/components/org-documents/DocumentsToSign'
import { DocumentsPrintList } from '@/components/org-documents/DocumentsPrintList'
import type { SubjectDocument } from '@/lib/org-documents/pending'
import { getOrgDocDict } from '@/lib/i18n/orgDocuments'

// Última etapa: ler e assinar os documentos da instituição (só existe se houver).
const DOCS_SECTION = 11

// ── Dictionary context — avoids prop drilling through all 10 sections ──────
const DictCtx = createContext<StaffFormDict>(ptDict)

// Readmissão (já foi obreiro, volta pela ligação de novo): os dados do
// último cadastro vêm preenchidos e a pessoa confirma que revisou o
// endereço (seção 2) e os documentos recuperados (seção 10).
export type ReadmissionInfo = { documentos?: string[] }
const ReadmCtx = createContext<ReadmissionInfo | null>(null)

function ReviewConfirm({ name, title, body, label, checked }: {
  name: string; title: string; body: string; label: string; checked: boolean
}) {
  return (
    <div className="sm:col-span-2 rounded-xl border border-sky-200 bg-sky-50 p-4 space-y-2" data-field={name}>
      <p className="text-sm font-bold text-sky-900">{title}</p>
      <p className="text-xs text-sky-800 leading-relaxed">{body}</p>
      <label className="flex items-start gap-2 text-sm font-semibold text-sky-900 cursor-pointer">
        <input type="checkbox" name={name} value="sim" required defaultChecked={checked}
          className="mt-0.5 accent-sky-600 flex-shrink-0" />
        {label}
      </label>
    </div>
  )
}

type Prefill = {
  nome?: string
  email?: string
  telefone?: string
  idioma?: string
}

type MinistryOption = { id: string; name: string }
type DocumentUrls = Record<string, { url: string; name: string; type: string; size?: number }>

type Props = {
  /** A instituição exige recomendação de um amigo (Configurações). */
  friendRequired?: boolean
  /** Rascunho reaberto na seção 4 porque falta informar o amigo. */
  friendMissing?: boolean
  /** Rascunho reaberto numa seção anterior que ficou incompleta. */
  sectionIncomplete?: boolean
  /** A pessoa ainda precisa dizer quem responde a recomendação (pastor ou liderança recente). */
  leaderReferenceRequired?: boolean
  slug: string
  token: string
  applicationId: string
  orgName: string
  ministryName?: string
  ministryId?: string | null
  ministries: MinistryOption[]
  prefill?: Prefill
  initialSection?: number
  initialData?: Record<string, unknown>
  initialLang?: string
  printMode?: boolean
  /** Documentos da instituição que pedem assinatura. */
  documents?: SubjectDocument[]
  documentUrls?: DocumentUrls
  /** Falso quando a pessoa já adiou o cadastro vezes demais (ver
   * CadastroIncompletoAlert) — nesse ponto o formulário não pode mais ser
   * abandonado, precisa ser concluído pra liberar o resto do sistema. */
  canExit?: boolean
  /** Já tem staff_profiles ativo — está só confirmando/atualizando cadastro
   * (ex.: importado em massa), já mora na base. Muda perguntas que
   * pressupõem alguém ainda chegando (ex.: "os filhos virão junto?"). */
  isUpdatingExisting?: boolean
  readmission?: ReadmissionInfo | null
}

// ── Helpers ──────────────────────────────────────────────────────────────────

// Sem min/max o <input type="date"> deixa digitar qualquer quantidade de
// dígitos no ano (ex.: "969999") — trava o valor entre 1900 e hoje.
const DATE_MIN = '1900-01-01'
const DATE_MAX = new Date().toISOString().slice(0, 10)

function Field({ label, name, defaultValue, placeholder, required, type = 'text', maxLength, min, max }: {
  label: string; name: string; defaultValue?: string; placeholder?: string
  required?: boolean; type?: string; maxLength?: number; min?: string; max?: string
}) {
  return (
    <div data-field={name}>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      <input name={name} type={type} defaultValue={defaultValue} placeholder={placeholder}
        required={required} maxLength={maxLength}
        min={type === 'date' ? (min ?? DATE_MIN) : undefined}
        max={type === 'date' ? (max ?? DATE_MAX) : undefined}
        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50" />
    </div>
  )
}

// A certidão de antecedentes da Polícia Federal só sai com o nome da mãe, e a
// PF confere nome, nascimento e mãe com o cadastro do CPF na Receita: precisa
// estar igual ao documento. O texto explica o porquê e lembra, com cuidado,
// de quem já perdeu a mãe. Quem não tem mãe no registro marca a caixinha (na
// PF é o "Não" ao lado do campo, que só passa se o CPF também não tiver).
function MotherNameField({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  const [naoConsta, setNaoConsta] = useState(data?.nome_mae_nao_consta === 'sim')
  return (
    <div className="sm:col-span-2" data-field="nome_mae">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {d.s2.nome_mae}{!naoConsta && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      <p className="text-xs text-gray-500 mb-2">{d.s2.nome_mae_hint}</p>
      {!naoConsta && (
        <input name="nome_mae" type="text" defaultValue={data?.nome_mae} required maxLength={150}
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50" />
      )}
      <label className="flex items-start gap-2 mt-2 text-xs text-gray-600">
        <input type="checkbox" className="mt-0.5" checked={naoConsta}
          onChange={e => setNaoConsta(e.target.checked)} />
        {d.s2.nome_mae_nao_consta}
      </label>
      <input type="hidden" name="nome_mae_nao_consta" value={naoConsta ? 'sim' : 'nao'} />
    </div>
  )
}

// Estrangeiro: cada país onde morou nos últimos 5 anos vira uma verificação
// de antecedentes (Police Clearance) no painel do DH. É a mesma exigência do
// Decreto 9.199/2017 para a autorização de residência. Fica salvo como texto
// "País A, País B" para aparecer legível na inscrição e no lápis.
function CountriesLivedField({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  const [rows, setRows] = useState<string[]>(() => {
    const parsed = (data?.paises_residencia ?? '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean)
    return parsed.length ? parsed : ['']
  })
  const inputClass = "w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50"
  return (
    <div className="sm:col-span-2" data-field="paises_residencia">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {d.s2.paises_residencia}<span className="text-red-500 ml-0.5">*</span>
      </label>
      <p className="text-xs text-gray-500 mb-2">{d.s2.paises_residencia_hint}</p>
      <div className="space-y-2">
        {rows.map((value, i) => (
          <div key={i} className="flex gap-2">
            <input type="text" value={value} required={i === 0} maxLength={80} placeholder={d.s2.paises_residencia_ph}
              onChange={e => setRows(prev => prev.map((r, idx) => idx === i ? e.target.value.replace(/[,;]/g, ' ') : r))}
              className={inputClass} />
            {i > 0 && (
              <button type="button" onClick={() => setRows(prev => prev.filter((_, idx) => idx !== i))}
                aria-label={d.s2.paises_residencia_remove}
                className="px-3 py-2.5 text-gray-400 hover:text-red-500 text-sm">✕</button>
            )}
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setRows(prev => [...prev, ''])}
        className="mt-2 text-xs font-medium text-amber-700 hover:underline">
        {d.s2.paises_residencia_add}
      </button>
      <input type="hidden" name="paises_residencia" value={rows.map(r => r.trim()).filter(Boolean).join(', ')} />
    </div>
  )
}

function TextArea({ label, name, defaultValue, placeholder, required, rows = 4 }: {
  label: string; name: string; defaultValue?: string; placeholder?: string; required?: boolean; rows?: number
}) {
  return (
    <div data-field={name}>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      <textarea name={name} defaultValue={defaultValue} placeholder={placeholder} required={required} rows={rows}
        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50 resize-none" />
    </div>
  )
}

function Select({ label, name, defaultValue, required, options, onChange }: {
  label: string; name: string; defaultValue?: string; required?: boolean
  options: { value: string; label: string }[]
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void
}) {
  const d = useContext(DictCtx)
  return (
    <div data-field={name}>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      <select name={name} defaultValue={defaultValue ?? ''} required={required} onChange={onChange}
        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50">
        <option value="" disabled>{d.nav.select_placeholder}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
}

function SectionTitle({ number, title }: { number: string; title: string }) {
  return (
    <div className="mb-6">
      <span className="text-xs font-bold text-amber-600 uppercase tracking-widest">{number}</span>
      <h2 className="text-xl font-bold text-gray-900 mt-1">{title}</h2>
      <div className="h-0.5 bg-amber-100 mt-3" />
    </div>
  )
}

function SubSection({ title }: { title: string }) {
  return <div className="sm:col-span-2 mt-2"><p className="text-sm font-semibold text-gray-700 border-t pt-3">{title}</p></div>
}

// ── CEP auto-fill ────────────────────────────────────────────────────────────

function CepAddressFields({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  const { value: cep, onChange: setCepRaw } = useMask('cep', data?.cep ?? '')
  const [endereco, setEndereco] = useState(data?.endereco ?? '')
  const [bairro, setBairro] = useState(data?.bairro ?? '')
  const [cidade, setCidade] = useState(data?.cidade ?? '')
  const [estado, setEstado] = useState(data?.estado ?? '')
  const [loadingCep, setLoadingCep] = useState(false)

  async function handleCepBlur() {
    const cleaned = cep.replace(/\D/g, '')
    if (cleaned.length !== 8) return
    setLoadingCep(true)
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cleaned}/json/`)
      const json = await res.json()
      if (!json.erro) {
        setEndereco(json.logradouro ?? '')
        setBairro(json.bairro ?? '')
        setCidade(json.localidade ?? '')
        setEstado(json.uf ?? '')
      }
    } catch { /* user fills manually */ }
    setLoadingCep(false)
  }

  return (
    <>
      <SubSection title={d.s2.endereco_section} />
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{d.s2.cep}</label>
        <input name="cep" value={cep} onChange={e => setCepRaw(e.target.value)} onBlur={handleCepBlur}
          placeholder="00000-000" maxLength={9} inputMode="numeric"
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50" />
        {loadingCep && <p className="text-xs text-amber-500 mt-1">{d.nav.loading_cep}</p>}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{d.s2.bairro}</label>
        <input name="bairro" value={bairro} onChange={e => setBairro(e.target.value)}
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50" />
      </div>
      <div className="sm:col-span-2">
        <label className="block text-sm font-medium text-gray-700 mb-1">{d.s2.endereco_rua}</label>
        <input name="endereco" value={endereco} onChange={e => setEndereco(e.target.value)}
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50" />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{d.s2.cidade} <span className="text-red-500">*</span></label>
        <input name="cidade" value={cidade} onChange={e => setCidade(e.target.value)} required
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50" />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{d.s2.estado} <span className="text-red-500">*</span></label>
        <input name="estado" value={estado} onChange={e => setEstado(e.target.value)} required
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50" />
      </div>
    </>
  )
}

function ZipAddressFields({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  return (
    <>
      <SubSection title={d.s2.endereco_section} />
      <Field label={d.s2.cep} name="cep" defaultValue={data?.cep} placeholder={d.s2.zip_ph} />
      <Field label={d.s2.bairro} name="bairro" defaultValue={data?.bairro} />
      <div className="sm:col-span-2">
        <Field label={d.s2.endereco_rua} name="endereco" defaultValue={data?.endereco} />
      </div>
      <Field label={d.s2.cidade} name="cidade" defaultValue={data?.cidade} required />
      <Field label={d.s2.estado} name="estado" defaultValue={data?.estado} required />
    </>
  )
}

// ── Escolas/especializações — lista dinâmica (nome + mês/ano de conclusão) ──

// Formata como MM/AAAA enquanto digita (só números, barra automática) —
// guarda direto nesse formato, sem depender do datepicker nativo de
// <input type="month"> (que ignora placeholder na maioria dos navegadores).
function formatMesAnoInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 6)
  return digits.length <= 2 ? digits : `${digits.slice(0, 2)}/${digits.slice(2)}`
}

// Aceita o novo formato (JSON array), o mês/ano salvo no formato antigo
// AAAA-MM (quando o campo ainda era <input type="month">) e texto livre de
// antes dessa mudança toda — sem isso, reabrir uma inscrição antiga perderia
// o dado.
function normalizeMesAno(mesAno?: string): string {
  const m = mesAno?.match(/^(\d{4})-(\d{2})$/)
  return m ? `${m[2]}/${m[1]}` : (mesAno ?? '')
}

function parseInstitutionSchools(raw?: string): InstitutionSchoolEntry[] {
  const empty = { escola: '', base: '', pais: '', mesAno: '' }
  if (!raw) return [empty]
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.length) {
      return parsed.map((r: unknown) => {
        const row = (r ?? {}) as Partial<InstitutionSchoolEntry>
        return { escola: row.escola ?? '', base: row.base ?? '', pais: row.pais ?? '', mesAno: normalizeMesAno(row.mesAno) }
      })
    }
  } catch { /* valor legado em texto livre, cai no fallback abaixo */ }
  return raw.trim() ? [{ ...empty, escola: raw }] : [empty]
}

type LanguageEntry = { idioma: string; fluencia: string }

// Aceita o novo formato (JSON array) e, se ainda não existir, tenta
// aproveitar os campos fixos antigos (idioma_portugues/ingles/espanhol/
// outro_idioma) — evita perder o que já tinha sido preenchido antes dessa
// mudança pra lista dinâmica.
function parseLanguages(raw: string | undefined, legacy: Record<string, string> | undefined): LanguageEntry[] {
  if (raw) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length) {
        return parsed.map((r: unknown) => {
          const row = (r ?? {}) as Partial<LanguageEntry>
          return { idioma: row.idioma ?? '', fluencia: row.fluencia ?? '' }
        })
      }
    } catch { /* segue pro fallback legado abaixo */ }
  }
  const legacyEntries: LanguageEntry[] = []
  if (legacy?.idioma_portugues) legacyEntries.push({ idioma: 'Português', fluencia: legacy.idioma_portugues })
  if (legacy?.idioma_ingles) legacyEntries.push({ idioma: 'Inglês', fluencia: legacy.idioma_ingles })
  if (legacy?.idioma_espanhol) legacyEntries.push({ idioma: 'Espanhol', fluencia: legacy.idioma_espanhol })
  if (legacy?.outro_idioma) legacyEntries.push({ idioma: legacy.outro_idioma, fluencia: '' })
  return legacyEntries.length ? legacyEntries : [{ idioma: '', fluencia: 'nativo' }]
}

function LanguagesField({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  const [rows, setRows] = useState<LanguageEntry[]>(() => parseLanguages(data?.idiomas, data))

  function updateRow(i: number, patch: Partial<LanguageEntry>) {
    setRows(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r))
  }
  function addRow() {
    setRows(prev => [...prev, { idioma: '', fluencia: 'basico' }])
  }
  function removeRow(i: number) {
    setRows(prev => prev.filter((_, idx) => idx !== i))
  }

  const serialized = JSON.stringify(rows.filter((r, i) => i === 0 || r.idioma.trim()))
  const inputClass = "w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50"

  return (
    <div className="sm:col-span-2 space-y-2">
      {rows.map((row, i) => (
        <div key={i} className="flex gap-2 items-end">
          <div className="flex-1">
            <label className="block text-xs text-gray-500 mb-0.5">
              {i === 0 ? d.s2.idioma_nativo : d.s2.idioma_outro_label}
            </label>
            <input type="text" value={row.idioma} onChange={e => updateRow(i, { idioma: e.target.value })}
              placeholder={d.s2.idioma_nativo_ph} required={i === 0} className={inputClass} />
          </div>
          {i > 0 && (
            <div className="w-40">
              <label className="block text-xs text-gray-500 mb-0.5">{d.s2.idioma_fluencia}</label>
              <select value={row.fluencia} onChange={e => updateRow(i, { fluencia: e.target.value })} className={inputClass}>
                <option value="basico">{d.opts.basic}</option>
                <option value="intermediario">{d.opts.intermediate}</option>
                <option value="avancado">{d.opts.advanced}</option>
                <option value="fluente">{d.opts.fluent}</option>
              </select>
            </div>
          )}
          {i > 0 && (
            <button type="button" onClick={() => removeRow(i)} aria-label={d.s2.escolas_instituicao_remove}
              className="px-3 py-2.5 text-gray-400 hover:text-red-500 text-sm">✕</button>
          )}
        </div>
      ))}
      <button type="button" onClick={addRow}
        className="text-xs font-semibold text-amber-600 hover:text-amber-800">
        {d.s2.idioma_add}
      </button>
      <input type="hidden" name="idiomas" value={serialized} readOnly />
    </div>
  )
}

function InstitutionSchoolsField({ label, placeholder, data }: { label: string; placeholder: string; data?: string }) {
  const d = useContext(DictCtx)
  const [rows, setRows] = useState<InstitutionSchoolEntry[]>(() => parseInstitutionSchools(data))
  const [splitDone, setSplitDone] = useState(false)

  function updateRow(i: number, patch: Partial<InstitutionSchoolEntry>) {
    setRows(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r))
  }
  function addRow() {
    setRows(prev => [...prev, { escola: '', base: '', pais: '', mesAno: '' }])
  }
  function removeRow(i: number) {
    setRows(prev => prev.filter((_, idx) => idx !== i))
  }

  function splitRow(i: number, parts: InstitutionSchoolEntry[]) {
    setRows(prev => prev.flatMap((r, idx) => idx === i ? parts : [r]))
    setSplitDone(true)
  }

  // Só serializa linhas com algum conteúdo — evita salvar um array cheio de
  // linhas vazias quando a pessoa clicou em "+" mas não preencheu.
  const serialized = JSON.stringify(rows.filter(r => r.escola.trim() || r.base.trim() || r.pais.trim() || r.mesAno.trim()))
  const inputClass = "w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50"

  return (
    <div className="sm:col-span-2 space-y-2">
      <label className="block text-sm font-medium text-gray-700">{label}</label>
      <p className="text-xs text-gray-500">{d.s2.escolas_instituicao_hint}</p>
      {splitDone && (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{d.s2.escolas_instituicao_split_done}</p>
      )}
      {rows.map((row, i) => {
        const parts = splitSchoolEntry(row)
        return (
        <div key={i} className="relative rounded-xl border border-gray-200 bg-white p-3 space-y-2">
          {rows.length > 1 && (
            <button type="button" onClick={() => removeRow(i)} aria-label={d.s2.escolas_instituicao_remove}
              className="absolute top-2 right-2 text-gray-400 hover:text-red-500 text-sm">✕</button>
          )}
          <input type="text" value={row.escola} onChange={e => updateRow(i, { escola: e.target.value })}
            placeholder={placeholder} className={`${inputClass} pr-8`} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">{d.s2.escolas_instituicao_local}</label>
              <input type="text" value={row.base} onChange={e => updateRow(i, { base: e.target.value })}
                placeholder={d.s2.escolas_instituicao_local_ph} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">{d.s2.escolas_instituicao_pais}</label>
              <input type="text" value={row.pais} onChange={e => updateRow(i, { pais: e.target.value })}
                placeholder={d.s2.escolas_instituicao_pais_ph} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">{d.s2.escolas_instituicao_mes_ano}</label>
              <input type="text" inputMode="numeric" value={row.mesAno}
                onChange={e => updateRow(i, { mesAno: formatMesAnoInput(e.target.value) })}
                placeholder="10/2026" maxLength={7} className={inputClass} />
            </div>
          </div>
          {parts && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2">
              <p className="text-xs text-amber-900">{d.s2.escolas_instituicao_split_ask}</p>
              <button type="button" onClick={() => splitRow(i, parts)}
                className="min-h-6 rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100">
                {tStaff(d.s2.escolas_instituicao_split, { count: String(parts.length) })}
              </button>
            </div>
          )}
        </div>
        )
      })}
      <button type="button" onClick={addRow}
        className="text-xs font-semibold text-amber-600 hover:text-amber-800">
        {d.s2.escolas_instituicao_add}
      </button>
      {/* Campo de verdade enviado no submit — mesmo `name` de sempre, só que
          agora carregando um JSON array em vez de texto livre. */}
      <input type="hidden" name="escolas_instituicao" value={serialized} readOnly />
    </div>
  )
}

// ── Sections ─────────────────────────────────────────────────────────────────

function S1Email({ prefill, data }: { prefill?: Prefill; data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s1.section} title={d.s1.title} />
      <Field label={d.s1.email} name="email" type="email"
        defaultValue={data?.email ?? prefill?.email} required />
      <InternationalPhoneField phoneName="celular" countryName="celular_country"
        label={d.s1.celular} defaultCountryIso="BR" defaultPhone={data?.celular ?? prefill?.telefone} />
    </div>
  )
}

function S2Dados({ prefill, data, onNationalityChange, orgName }: {
  prefill?: Prefill; data?: Record<string, string>
  onNationalityChange?: (isBrazilian: boolean) => void
  orgName: string
}) {
  const d = useContext(DictCtx)
  const readm = useContext(ReadmCtx)
  const [estrangeiro, setEstrangeiro] = useState(data?.is_brasileiro === 'nao')

  function handleNationality(e: React.ChangeEvent<HTMLSelectElement>) {
    const isForeigner = e.target.value === 'nao'
    setEstrangeiro(isForeigner)
    onNationalityChange?.(!isForeigner)
  }

  return (
    <div className="space-y-4">
      <SectionTitle number={d.s2.section} title={d.s2.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Field label={d.s2.nome} name="nome" defaultValue={data?.nome ?? prefill?.nome} required />
        </div>
        <Select label={d.s2.sexo} name="sexo" required defaultValue={data?.sexo} options={[
          { value: 'M', label: d.opts.gender_m },
          { value: 'F', label: d.opts.gender_f },
        ]} />
        <Field label={d.s2.data_nascimento} name="data_nascimento" type="date"
          defaultValue={data?.data_nascimento} required />
        <Select label={d.s2.estado_civil} name="estado_civil" required defaultValue={data?.estado_civil} options={[
          { value: 'solteiro', label: d.s3.solteiro },
          { value: 'casado', label: d.s3.casado },
          { value: 'divorciado', label: d.s3.divorciado },
          { value: 'viuvo', label: d.s3.viuvo },
        ]} />
        <Select label={d.s2.is_brasileiro} name="is_brasileiro" required
          defaultValue={data?.is_brasileiro}
          options={[
            { value: 'sim', label: d.s2.is_brasileiro_sim },
            { value: 'nao', label: d.s2.is_brasileiro_nao },
          ]} onChange={handleNationality} />
        {estrangeiro && <>
          <Field label={d.s2.nacionalidade} name="nacionalidade" defaultValue={data?.nacionalidade} required />
          <Select label={d.s2.fluencia_portugues} name="fluencia_portugues"
            defaultValue={data?.fluencia_portugues}
            options={[
              { value: 'basico', label: d.opts.basic },
              { value: 'intermediario', label: d.opts.intermediate },
              { value: 'avancado', label: d.opts.advanced },
              { value: 'fluente', label: d.opts.fluent },
            ]} />
          <Select label={d.s2.idioma_preferencia} name="idioma_preferencia_comunicacao"
            defaultValue={data?.idioma_preferencia_comunicacao}
            options={[
              { value: 'portugues', label: d.s2.idioma_portugues },
              { value: 'ingles', label: d.s2.idioma_ingles },
              { value: 'espanhol', label: d.s2.idioma_espanhol },
              { value: 'outro', label: d.opts.other },
            ]} />
        </>}

        <SubSection title={d.s2.formacao_section} />
        <Select label={d.s2.escolaridade} name="escolaridade" required defaultValue={data?.escolaridade} options={[
          { value: 'fundamental', label: d.s2.fundamental },
          { value: 'medio', label: d.s2.medio },
          { value: 'tecnico', label: d.s2.tecnico },
          { value: 'superior_incompleto', label: d.s2.superior_incompleto },
          { value: 'superior', label: d.s2.superior },
          { value: 'pos_graduacao', label: d.s2.pos_graduacao },
          { value: 'mestrado', label: d.s2.mestrado },
          { value: 'doutorado', label: d.s2.doutorado },
        ]} />
        <Field label={d.s2.profissao} name="profissao" defaultValue={data?.profissao} />
        <div className="sm:col-span-2">
          <TextArea label={d.s2.habilidades} name="habilidades" defaultValue={data?.habilidades} rows={3}
            placeholder={d.s2.habilidades_ph} />
        </div>
        <div className="sm:col-span-2">
          <Field label={d.s2.especializacao_profissional} name="especializacao_profissional"
            defaultValue={data?.especializacao_profissional}
            placeholder={d.s2.especializacao_profissional_ph} />
        </div>
        <InstitutionSchoolsField
          label={tStaff(d.s2.escolas_instituicao, { orgName: orgShortName(orgName) })}
          placeholder={d.s2.escolas_instituicao_ph}
          data={data?.escolas_instituicao ?? data?.escolas_jocum}
        />

        <SubSection title={d.s2.idiomas_section} />
        <LanguagesField data={data} />

        <SubSection title={d.s2.documentos_section} />
        {!estrangeiro ? (<>
          <MaskedInput mask="rg" name="rg" label={d.s2.rg} defaultValue={data?.rg} />
          <MaskedInput mask="cpf" name="cpf" label={d.s2.cpf} defaultValue={data?.cpf} required />
          <Field label={d.s2.passaporte_opcional} name="passaporte" defaultValue={data?.passaporte} maxLength={20} />
          <MotherNameField data={data} />
        </>) : (<>
          <div className="sm:col-span-2">
            <Field label={d.s2.passaporte_obrigatorio} name="passaporte" defaultValue={data?.passaporte}
              required maxLength={20} placeholder="Ex: AB123456" />
          </div>
          <CountriesLivedField data={data} />
        </>)}

        {!estrangeiro
          ? <CepAddressFields data={data} />
          : <ZipAddressFields data={data} />
        }
        <Field label={d.s2.pais} name="pais" defaultValue={data?.pais ?? (estrangeiro ? '' : 'Brasil')} required />
        {readm && (
          <ReviewConfirm name="readm_endereco_revisado" title={d.readmission.address_title}
            body={d.readmission.address_body} label={d.readmission.address_confirm}
            checked={data?.readm_endereco_revisado === 'sim'} />
        )}

        <SubSection title={d.s2.redes_section} />
        <Field label={d.s2.instagram} name="instagram" defaultValue={data?.instagram} placeholder="@usuario" />
        <Field label={d.s2.facebook} name="facebook" defaultValue={data?.facebook} />
        <Field label={d.s2.tiktok} name="tiktok" defaultValue={data?.tiktok} />
        <Field label={d.s2.linkedin} name="linkedin" defaultValue={data?.linkedin} />

        <SubSection title={d.s2.emergencia_section} />
        <p className="sm:col-span-2 -mt-1 text-xs text-gray-500">{d.s2.emergencia_hint}</p>
        <Field label={d.s2.emergencia_nome} name="emergencia_nome" defaultValue={data?.emergencia_nome} required />
        <Field label={d.s2.emergencia_parentesco} name="emergencia_parentesco" defaultValue={data?.emergencia_parentesco} required />
        <InternationalPhoneField phoneName="emergencia_telefone" countryName="emergencia_telefone_country"
          label={d.s2.emergencia_telefone} defaultCountryIso="BR"
          defaultPhone={data?.emergencia_telefone} required />
        <Field label={d.s2.emergencia_email} name="emergencia_email" type="email" defaultValue={data?.emergencia_email} />
      </div>
    </div>
  )
}

function anosDesde(dateStr: string): number | null {
  if (!dateStr) return null
  const then = new Date(dateStr + 'T00:00:00')
  if (Number.isNaN(then.getTime())) return null
  const now = new Date()
  let years = now.getFullYear() - then.getFullYear()
  const beforeAnniversary = now.getMonth() < then.getMonth() ||
    (now.getMonth() === then.getMonth() && now.getDate() < then.getDate())
  if (beforeAnniversary) years -= 1
  return years >= 0 ? years : null
}

function idadeCrianca(dateStr: string, d: StaffFormDict): string | null {
  if (!dateStr) return null
  const then = new Date(dateStr + 'T00:00:00')
  if (Number.isNaN(then.getTime())) return null
  const now = new Date()
  if (then > now) return null
  let years = now.getFullYear() - then.getFullYear()
  let months = now.getMonth() - then.getMonth()
  if (now.getDate() < then.getDate()) months -= 1
  if (months < 0) { years -= 1; months += 12 }
  if (years < 0) return null
  if (years >= 5) return tStaff(d.s3.filhos_idade_anos, { anos: String(years) })
  if (years === 0) return tStaff(d.s3.filhos_idade_meses, { meses: String(months) })
  if (months === 0) return tStaff(d.s3.filhos_idade_anos, { anos: String(years) })
  return tStaff(d.s3.filhos_idade_anos_meses, { anos: String(years), meses: String(months) })
}

type ChildEntry = { nome: string; sexo: string; data_nascimento: string }

function parseChildren(raw?: string): ChildEntry[] {
  if (!raw) return [{ nome: '', sexo: '', data_nascimento: '' }]
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.length) {
      return parsed.map((r: unknown) => {
        const row = (r ?? {}) as Partial<ChildEntry>
        return { nome: row.nome ?? '', sexo: row.sexo ?? '', data_nascimento: row.data_nascimento ?? '' }
      })
    }
  } catch { /* valor legado em texto livre, cai no fallback abaixo */ }
  return raw.trim() ? [{ nome: raw, sexo: '', data_nascimento: '' }] : [{ nome: '', sexo: '', data_nascimento: '' }]
}

function ChildrenField({ data }: { data?: string }) {
  const d = useContext(DictCtx)
  const [rows, setRows] = useState<ChildEntry[]>(() => parseChildren(data))

  function updateRow(i: number, patch: Partial<ChildEntry>) {
    setRows(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r))
  }
  function addRow() {
    setRows(prev => [...prev, { nome: '', sexo: '', data_nascimento: '' }])
  }
  function removeRow(i: number) {
    setRows(prev => prev.filter((_, idx) => idx !== i))
  }

  const filled = rows.filter(r => r.nome.trim())
  const serialized = JSON.stringify(filled)
  const inputClass = "w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50"

  return (
    <div className="sm:col-span-2 space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-sm font-medium text-gray-700">{d.s3.filhos_dados}</label>
        <span className="text-xs font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
          {tStaff(d.s3.filhos_contagem, { count: String(filled.length) })}
        </span>
      </div>
      {rows.map((row, i) => (
        <div key={i} className="relative rounded-xl border border-gray-200 bg-white p-3 space-y-2">
          {rows.length > 1 && (
            <button type="button" onClick={() => removeRow(i)} aria-label={d.s3.filhos_remove}
              className="absolute top-2 right-2 text-gray-400 hover:text-red-500 text-sm">✕</button>
          )}
          <input type="text" value={row.nome} onChange={e => updateRow(i, { nome: e.target.value })}
            placeholder={d.s3.filhos_nome_ph} required className={`${inputClass} pr-8`} />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">{d.s3.filhos_sexo}</label>
              <select value={row.sexo} onChange={e => updateRow(i, { sexo: e.target.value })} className={inputClass}>
                <option value="" disabled>{d.nav.select_placeholder}</option>
                <option value="M">{d.opts.gender_m}</option>
                <option value="F">{d.opts.gender_f}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">{d.s3.filhos_nascimento}</label>
              <input type="date" value={row.data_nascimento} max={new Date().toISOString().slice(0, 10)}
                onChange={e => updateRow(i, { data_nascimento: e.target.value })} className={inputClass} />
              {row.data_nascimento && (
                <p className="text-xs text-amber-700 mt-1">{idadeCrianca(row.data_nascimento, d)}</p>
              )}
            </div>
          </div>
        </div>
      ))}
      <button type="button" onClick={addRow}
        className="text-xs font-semibold text-amber-600 hover:text-amber-800">
        {d.s3.filhos_add}
      </button>
      <input type="hidden" name="filhos_dados" value={serialized} readOnly />
    </div>
  )
}

function S3Familia({ data, estadoCivilS2, isUpdatingExisting }: { data?: Record<string, string>; estadoCivilS2?: string; isUpdatingExisting?: boolean }) {
  const d = useContext(DictCtx)
  const estadoCivil = data?.estado_civil_atual ?? estadoCivilS2 ?? ''
  const [temFilhos, setTemFilhos] = useState(data?.tem_filhos === 'sim')
  const [dataCasamento, setDataCasamento] = useState(data?.data_casamento ?? '')
  const anosCasados = anosDesde(dataCasamento)

  const civilMap: Record<string, string> = {
    solteiro: d.s3.solteiro,
    casado: d.s3.casado,
    divorciado: d.s3.divorciado,
    viuvo: d.s3.viuvo,
  }

  return (
    <div className="space-y-4">
      <SectionTitle number={d.s3.section} title={d.s3.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <input type="hidden" name="estado_civil_atual" value={estadoCivil} />
        {estadoCivil && (
          <div className="sm:col-span-2 bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-sm text-gray-600">
            {d.s3.civil_label} <strong>{civilMap[estadoCivil] ?? estadoCivil}</strong>
            <span className="text-xs text-gray-400 ml-2">{d.s3.civil_from_s2}</span>
          </div>
        )}

        {estadoCivil === 'casado' && <>
          <SubSection title={d.s3.conjuge_section} />
          <Field label={d.s3.conjuge_nome} name="conjuge_nome" defaultValue={data?.conjuge_nome} required />
          <Field label={d.s3.conjuge_data_nascimento} name="conjuge_nascimento" type="date" defaultValue={data?.conjuge_nascimento} />
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{d.s3.data_casamento}</label>
            <input type="date" name="data_casamento" value={dataCasamento} max={new Date().toISOString().slice(0, 10)}
              onChange={e => setDataCasamento(e.target.value)}
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50" />
            {anosCasados !== null && (
              <p className="text-xs text-amber-700 mt-1">{tStaff(d.s3.data_casamento_anos, { anos: String(anosCasados) })}</p>
            )}
          </div>
          <Select label={d.s3.conjuge_vira} name="conjuge_vira" defaultValue={data?.conjuge_vira} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} />
          <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 leading-relaxed">
            {d.s3.certidao_casamento_notice}
          </div>
        </>}

        <div className="sm:col-span-2 mt-2">
          <Select label={d.s3.tem_filhos} name="tem_filhos" defaultValue={data?.tem_filhos} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setTemFilhos(e.target.value === 'sim')} />
        </div>
        {temFilhos && <>
          <ChildrenField data={data?.filhos_dados} />
          {isUpdatingExisting ? (
            <Select label={d.s3.filhos_moram_com_voce} name="filhos_moram_com_voce" defaultValue={data?.filhos_moram_com_voce} options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
            ]} />
          ) : (
            <Select label={d.s3.filhos_virao} name="filhos_virao" defaultValue={data?.filhos_virao} options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
            ]} />
          )}
        </>}
      </div>
    </div>
  )
}

/** Pastor ou liderança recente: a mesma escolha nas seções 4 e 5. */
function ReferenceChoice({ value, onChange, leaderLabel }: { value: string; onChange: (v: string) => void; leaderLabel: string }) {
  const d = useContext(DictCtx)
  return (
    <fieldset data-field="referencia_por">
      <legend className="block text-sm font-medium text-gray-700 mb-1">
        {d.s4.referencia_por}<span className="text-red-500 ml-0.5">*</span>
      </legend>
      <div className="grid sm:grid-cols-2 gap-2">
        {[{ v: 'pastor', label: d.s4.referencia_pastor }, { v: 'lider', label: leaderLabel }].map(o => (
          <label key={o.v} className={`flex min-h-11 items-center gap-3 rounded-xl border px-4 py-2.5 text-sm cursor-pointer transition-colors ${value === o.v ? 'border-amber-400 bg-amber-50 font-semibold text-gray-900' : 'border-gray-200 bg-gray-50 text-gray-700 hover:border-amber-300'}`}>
            <input type="radio" name="referencia_por" value={o.v} required checked={value === o.v} onChange={() => onChange(o.v)}
              className="size-4 flex-shrink-0 accent-amber-600" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function S4Igreja({ data, isUpdatingExisting, friendRequired, leaderReferenceRequired }: { data?: Record<string, string>; isUpdatingExisting?: boolean; friendRequired?: boolean; leaderReferenceRequired?: boolean }) {
  const d = useContext(DictCtx)
  const [conversou, setConversou] = useState(data?.conversou_pastor === 'sim')
  const [referenciaPor, setReferenciaPor] = useState(data?.referencia_por ?? '')
  const askReference = !isUpdatingExisting && leaderReferenceRequired
  const [participa, setParticipa] = useState(data?.tem_ministerio === 'sim')
  const [lideranca, setLideranca] = useState(data?.tem_lideranca === 'sim')
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s4.section} title={d.s4.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Field label={d.s4.igreja_nome} name="igreja_nome" defaultValue={data?.igreja_nome} required />
        </div>
        <Field label={d.s4.igreja_cidade} name="igreja_cidade" defaultValue={data?.igreja_cidade} required />
        <Field label={d.s4.tempo_igreja} name="tempo_igreja" defaultValue={data?.tempo_igreja} required />
        <Select label={d.s4.membro} name="membro_oficial" defaultValue={data?.membro_oficial} options={[
          { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
        ]} />
        <Select label={d.s4.tem_ministerio} name="tem_ministerio" defaultValue={data?.tem_ministerio} options={[
          { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
        ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setParticipa(e.target.value === 'sim')} />
        {participa && <>
          <Field label={d.s4.ministerio_qual} name="ministerio_qual" defaultValue={data?.ministerio_qual} />
          <Select label={d.s4.tem_lideranca} name="tem_lideranca" defaultValue={data?.tem_lideranca} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setLideranca(e.target.value === 'sim')} />
          {lideranca && <Field label={d.s4.lideranca_qual} name="lideranca_cargo" defaultValue={data?.lideranca_cargo} />}
        </>}

        {askReference && <>
          <SubSection title={d.s4.referencia_section} />
          <div className="sm:col-span-2 space-y-2">
            <ReferenceChoice value={referenciaPor} onChange={setReferenciaPor} leaderLabel={d.s4.referencia_lider} />
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
              {referenciaPor === 'lider' ? d.s4.referencia_lider_hint : d.s4.pastor_hint}
            </p>
          </div>
        </>}
        {/* Escolha já feita e ainda guardada, quando o DH resolveu a etapa. */}
        {!askReference && data?.referencia_por && <input type="hidden" name="referencia_por" value={data.referencia_por} />}

        <SubSection title={d.s4.pastor_section} />
        <Field label={d.s4.pastor_nome} name="pastor_nome" defaultValue={data?.pastor_nome} required />
        <Field label={d.s4.pastor_cargo} name="pastor_cargo" defaultValue={data?.pastor_cargo} />
        <Field label={d.s4.pastor_email} name="pastor_email" type="email" defaultValue={data?.pastor_email} required={askReference && referenciaPor !== 'lider'} />
        <InternationalPhoneField phoneName="pastor_telefone" countryName="pastor_telefone_country"
          label={d.s4.pastor_telefone} defaultCountryIso="BR"
          defaultPhone={data?.pastor_telefone} />

        <div className="sm:col-span-2">
          <Select label={d.s4.conversou_pastor} name="conversou_pastor" required
            defaultValue={data?.conversou_pastor}
            options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
            ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setConversou(e.target.value === 'sim')} />
        </div>
        {conversou && (
          <div className="sm:col-span-2">
            <Select label={d.s4.pastor_concorda} name="pastor_concorda"
              defaultValue={data?.pastor_concorda}
              options={[
                { value: 'sim', label: d.opts.yes },
                { value: 'parcialmente', label: d.opts.partially },
                { value: 'nao', label: d.opts.no },
              ]} />
          </div>
        )}
        <div className="sm:col-span-2">
          <Select label={d.s4.igreja_ciente} name="igreja_ciente" required
            defaultValue={data?.igreja_ciente}
            options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no }, { value: 'parcialmente', label: d.opts.partially },
            ]} />
        </div>

        {friendRequired && <>
          <SubSection title={d.s4.amigo_section} />
          <div className="sm:col-span-2">
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">{d.s4.amigo_hint}</p>
          </div>
          <Field label={d.s4.amigo_nome} name="amigo_nome" defaultValue={data?.amigo_nome} required />
          <Field label={d.s4.amigo_email} name="amigo_email" type="email" defaultValue={data?.amigo_email} required />
          <InternationalPhoneField phoneName="amigo_telefone" countryName="amigo_telefone_country"
            label={d.s4.amigo_telefone} defaultCountryIso="BR"
            defaultPhone={data?.amigo_telefone} />
        </>}
      </div>
    </div>
  )
}

function S5Experiencia({ data, church, isUpdatingExisting, askReference }: {
  data?: Record<string, string>; isUpdatingExisting?: boolean
  /** Respostas da seção 4: a escolha de quem responde e o contato do pastor. */
  church?: Record<string, string>
  askReference?: boolean
}) {
  const d = useContext(DictCtx)
  const [tipo, setTipo] = useState(data?.experiencia_recente_tipo ?? '')
  const [referenciaPor, setReferenciaPor] = useState(church?.referencia_por ?? '')
  const temLider = tipo === 'escola' || tipo === 'missao'
  const leaderAnswers = !!askReference && temLider && referenciaPor === 'lider'
  // A escolha volta aqui, com a pessoa já pensando na escola/projeto: muda no
  // lugar, sem voltar à seção 4. Sem escola nem projeto, só resta o pastor.
  const pastorAnswers = !!askReference && !!tipo && (!temLider || referenciaPor === 'pastor')
  const referenceBlock = askReference && tipo && (
    <>
      {temLider ? <>
        <SubSection title={d.s4.referencia_section} />
        <div className="sm:col-span-2 space-y-2">
          <ReferenceChoice value={referenciaPor} onChange={setReferenciaPor}
            leaderLabel={tipo === 'escola' ? d.s5.referencia_lider_escola : d.s5.referencia_lider_missao} />
          <p className="text-xs text-gray-600">{leaderAnswers ? d.s5.referencia_lider_hint : d.s5.referencia_pode_mudar}</p>
        </div>
      </> : <>
        <input type="hidden" name="referencia_por" value="pastor" />
        {church?.referencia_por === 'lider' && (
          <p className="sm:col-span-2 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">{d.s5.referencia_sem_lider}</p>
        )}
      </>}
      {pastorAnswers && !church?.pastor_email?.trim() && <>
        <Field label={`${d.s4.pastor_email}${church?.pastor_nome ? ` (${church.pastor_nome})` : ''}`} name="pastor_email" type="email" required />
        <InternationalPhoneField phoneName="pastor_telefone" countryName="pastor_telefone_country"
          label={d.s4.pastor_telefone} defaultCountryIso="BR" defaultPhone={church?.pastor_telefone} />
      </>}
    </>
  )
  const [conhece, setConhece] = useState(data?.conhece_alguem === 'sim')
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s5.section} title={d.s5.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Select label={d.s5.tipo_label} name="experiencia_recente_tipo" required
            defaultValue={data?.experiencia_recente_tipo}
            options={[
              ...(isUpdatingExisting ? [{ value: 'ja_sirvo', label: d.s5.tipo_ja_sirvo }] : []),
              { value: 'escola', label: d.s5.tipo_escola },
              { value: 'missao', label: d.s5.tipo_missao },
              { value: 'nenhuma', label: d.s5.tipo_nenhuma },
            ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setTipo(e.target.value)} />
        </div>

        {tipo === 'escola' && <>
          <Field label={d.s5.escola_nome} name="escola_nome" defaultValue={data?.escola_nome} required />
          <Field label={d.s5.escola_periodo} name="escola_periodo" defaultValue={data?.escola_periodo} />
          {referenceBlock}
          <SubSection title={d.s5.escola_lideranca_section} />
          <Field label={d.s5.escola_lider_nome} name="escola_lider_nome" defaultValue={data?.escola_lider_nome} required />
          <Field label={d.s5.escola_lider_email} name="escola_lider_email" type="email" defaultValue={data?.escola_lider_email} required={leaderAnswers} />
          <InternationalPhoneField phoneName="escola_lider_tel" countryName="escola_lider_tel_country"
            label={d.s5.escola_lider_tel} defaultCountryIso="BR" defaultPhone={data?.escola_lider_tel} required />
        </>}

        {tipo === 'missao' && <>
          <div className="sm:col-span-2">
            <TextArea label={d.s5.missao_descricao} name="missao_descricao"
              defaultValue={data?.missao_descricao} required rows={4} />
          </div>
          <Field label={d.s5.missao_organizacao} name="missao_organizacao"
            defaultValue={data?.missao_organizacao} required />
          <Field label={d.s5.missao_duracao} name="missao_duracao" defaultValue={data?.missao_duracao} />
          {referenceBlock}
          <SubSection title={d.s5.missao_lideranca_section} />
          <Field label={d.s5.missao_lider_nome} name="missao_lider_nome" defaultValue={data?.missao_lider_nome} required />
          <Field label={d.s5.missao_lider_email} name="missao_lider_email" type="email" defaultValue={data?.missao_lider_email} required={leaderAnswers} />
          <InternationalPhoneField phoneName="missao_lider_tel" countryName="missao_lider_tel_country"
            label={d.s5.missao_lider_tel} defaultCountryIso="BR" defaultPhone={data?.missao_lider_tel} required />
        </>}

        {!temLider && referenceBlock}

        <SubSection title={d.s5.conexao_section} />
        <div className="sm:col-span-2">
          <Select label={d.s5.conhece_parente} name="conhece_alguem"
            defaultValue={data?.conhece_alguem}
            options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
            ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setConhece(e.target.value === 'sim')} />
        </div>
        {conhece && <>
          <Select label={d.s5.vinculo_tipo} name="vinculo_tipo" defaultValue={data?.vinculo_tipo} options={[
            { value: 'parente', label: d.s5.parentesco }, { value: 'conhecido', label: d.s5.conhecido },
          ]} />
          <Field label={d.s5.vinculo_nome} name="vinculo_nome" defaultValue={data?.vinculo_nome} />
          <div className="sm:col-span-2">
            <TextArea label={d.s5.vinculo_descricao} name="vinculo_descricao"
              defaultValue={data?.vinculo_descricao} rows={2} />
          </div>
        </>}
      </div>
    </div>
  )
}

function S6ServirBase({ data, ministries, ministryId, isUpdatingExisting }: {
  data?: Record<string, string>; ministries: MinistryOption[]; ministryId?: string | null; isUpdatingExisting?: boolean
}) {
  const d = useContext(DictCtx)
  const [modalidade, setModalidade] = useState(data?.modalidade_servico ?? '')
  const [semProjeto, setSemProjeto] = useState(data?.sem_projeto === 'sim')
  const [dataInicio, setDataInicio] = useState(data?.data_inicio ?? data?.data_chegada ?? '')
  const [hospedagem, setHospedagem] = useState(data?.hospedagem_base ?? '')
  const temporario = modalidade === 'temporario'
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s6.section} title={d.s6.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Select label={isUpdatingExisting ? d.s6.como_servir_update : d.s6.como_servir} name="modalidade_servico" required
            defaultValue={data?.modalidade_servico}
            options={[
              { value: 'integral', label: d.s6.integral },
              { value: 'parcial', label: d.s6.parcial },
              { value: 'temporario', label: d.s6.temporario },
            ]} onChange={e => setModalidade(e.target.value)} />
        </div>
        {temporario ? (
          <>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {d.s6.data_inicio}<span className="text-red-500 ml-0.5">*</span>
              </label>
              <input type="date" name="data_inicio" value={dataInicio} required
                min={DATE_MAX} max="2100-12-31"
                onChange={e => setDataInicio(e.target.value)}
                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50" />
            </div>
            <Field label={d.s6.data_fim} name="data_fim" type="date"
              defaultValue={data?.data_fim} required
              min={dataInicio || DATE_MAX} max="2100-12-31" />
          </>
        ) : (
          <>
            <Field label={isUpdatingExisting ? d.s6.quanto_tempo_update : d.s6.quanto_tempo} name="tempo_servico"
              defaultValue={data?.tempo_servico} required
              placeholder={d.s6.quanto_tempo_ph} />
            {!isUpdatingExisting && (
              <Field label={d.s6.data_chegada} name="data_chegada" type="date"
                defaultValue={data?.data_chegada} min={DATE_MAX} max="2100-12-31" />
            )}
          </>
        )}
        {!isUpdatingExisting && (
          <div className={hospedagem === 'nao' ? undefined : 'sm:col-span-2'}>
            <Select label={d.s6.hospedagem_base} name="hospedagem_base" required
              defaultValue={data?.hospedagem_base}
              options={[
                { value: 'sim', label: d.s6.hospedagem_sim },
                { value: 'nao', label: d.s6.hospedagem_nao },
                { value: 'nao_sei', label: d.s6.hospedagem_nao_sei },
              ]} onChange={e => setHospedagem(e.target.value)} />
          </div>
        )}
        {!isUpdatingExisting && hospedagem === 'nao' && (
          <Field label={d.s6.hospedagem_onde} name="hospedagem_onde" maxLength={200}
            defaultValue={data?.hospedagem_onde} placeholder={d.s6.hospedagem_onde_ph} />
        )}
        {ministries.length > 0 && (
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {isUpdatingExisting ? d.s6.qual_ministerio_update : d.s6.qual_ministerio}
            </label>
            <SearchableSelectModal
              name="ministerio_escolhido"
              defaultValue={data?.ministerio_escolhido ?? ministryId ?? ''}
              options={ministries.map(m => ({ id: m.id, label: m.name }))}
              placeholder={d.s6.ministerio_placeholder}
              searchPlaceholder={d.s6.ministerio_search_placeholder}
              title={d.s6.ministerio_modal_title}
              emptyLabel={d.s6.ministerio_empty}
            />
          </div>
        )}
        <div className="sm:col-span-2">
          <TextArea label={isUpdatingExisting ? d.s6.motivacao_update : d.s6.motivacao} name="motivacao"
            defaultValue={data?.motivacao} required rows={4}
            placeholder={isUpdatingExisting ? d.s6.motivacao_update_ph : d.s6.motivacao_ph} />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            {d.s6.projeto}{!semProjeto && <span className="text-red-500 ml-0.5">*</span>}
          </label>
          {isUpdatingExisting && (
            <p className="text-xs text-gray-400 mb-1.5">{d.s6.projeto_hint_update}</p>
          )}
          {!semProjeto && (
            <textarea name="projeto_comunidade" defaultValue={data?.projeto_comunidade} required rows={4}
              placeholder={d.s6.projeto_ph}
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-gray-50 resize-none" />
          )}
          <label className="flex items-start gap-2 mt-2 text-xs text-gray-600">
            <input type="checkbox" className="mt-0.5" checked={semProjeto}
              onChange={e => setSemProjeto(e.target.checked)} />
            {d.s6.sem_projeto_label}
          </label>
          <input type="hidden" name="sem_projeto" value={semProjeto ? 'sim' : 'nao'} />
        </div>
      </div>
    </div>
  )
}

// Página oficial do serviço (gov.br), com o botão "Iniciar" que leva ao
// sistema da Polícia Federal. Gratuito, emissão na hora, validade de 90 dias.
const PF_CERTIDAO_URL = 'https://www.gov.br/pt-br/servicos/emitir-certidao-de-antecedentes-criminais'

function DocUpload({ label, name, documentUrls }: { label: string; name: string; documentUrls?: DocumentUrls }) {
  const d = useContext(DictCtx)
  return (
    <FileInputField name={name} accept="image/jpeg,image/png,image/webp,application/pdf"
      tone="amber" icon={<FileText size={16} aria-hidden />}
      title={label} badgeLabel={d.nav.doc_optional} readyLabel={d.nav.doc_ready}
      dropLabel={d.nav.doc_drop_generic} dropHint={d.nav.doc_drop_hint} attachedLabel={d.nav.doc_attached}
      changeLabel={d.nav.change_file} removeLabel={d.nav.remove_file}
      existingFileUrl={documentUrls?.[name]?.url}
      existingFileName={documentUrls?.[name]?.name}
      existingFileType={documentUrls?.[name]?.type}
      existingFileSize={documentUrls?.[name]?.size} />
  )
}

function S7Saude({ data, documentUrls }: { data?: Record<string, string>; documentUrls?: DocumentUrls }) {
  const d = useContext(DictCtx)
  const [problema, setProblema] = useState(data?.problema_saude === 'sim')
  const [limitacao, setLimitacao] = useState(data?.limitacao_fisica === 'sim')
  const [remedio, setRemedio] = useState(data?.remedio_controlado === 'sim')
  const [alergia, setAlergia] = useState(data?.tem_alergia === 'sim')
  const algumaDoenca = problema || limitacao || remedio || alergia
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s7.section} title={d.s7.title} />
      <div className="grid grid-cols-1 gap-4">
        <Select label={d.s7.problema_saude} name="problema_saude" required
          defaultValue={data?.problema_saude}
          options={[{ value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no }]}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setProblema(e.target.value === 'sim')} />
        {problema && (<>
          <TextArea label={d.s7.problema_saude_desc} name="problema_saude_descricao"
            defaultValue={data?.problema_saude_descricao} required rows={3} />
          <DocUpload label={d.s7.problema_saude_doc} name="doc_problema_saude" documentUrls={documentUrls} />
        </>)}

        <Select label={d.s7.limitacao_fisica} name="limitacao_fisica" required
          defaultValue={data?.limitacao_fisica}
          options={[{ value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no }]}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setLimitacao(e.target.value === 'sim')} />
        {limitacao && (<>
          <TextArea label={d.s7.limitacao_fisica_desc} name="limitacao_fisica_descricao"
            defaultValue={data?.limitacao_fisica_descricao} required rows={3} />
          <DocUpload label={d.s7.limitacao_fisica_doc} name="doc_limitacao_fisica" documentUrls={documentUrls} />
        </>)}

        <Select label={d.s7.medicamento_controlado} name="remedio_controlado" required
          defaultValue={data?.remedio_controlado}
          options={[{ value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no }]}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setRemedio(e.target.value === 'sim')} />
        {remedio && (<>
          <TextArea label={d.s7.medicamento_controlado_desc} name="remedio_controlado_descricao"
            defaultValue={data?.remedio_controlado_descricao} required rows={3} />
          <DocUpload label={d.s7.medicamento_controlado_doc} name="doc_remedio_controlado" documentUrls={documentUrls} />
        </>)}

        <Select label={d.s7.alergia} name="tem_alergia" required
          defaultValue={data?.tem_alergia}
          options={[{ value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no }]}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setAlergia(e.target.value === 'sim')} />
        {alergia && (<>
          <TextArea label={d.s7.alergia_desc} name="alergia_descricao"
            defaultValue={data?.alergia_descricao} required rows={3} />
          <DocUpload label={d.s7.alergia_doc} name="doc_alergia" documentUrls={documentUrls} />
        </>)}

        {algumaDoenca && (
          <p className="text-xs text-gray-500 -mt-1">{d.s7.doc_hint}</p>
        )}
      </div>
    </div>
  )
}

function S8Legal({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  const [pendencia, setPendencia] = useState(data?.pendencia_judicial === 'sim')
  const decls = [
    { name: 'decl_sem_condenacao_menor', text: d.s8.decl_sem_condenacao_menor },
    { name: 'decl_compromisso', text: d.s8.decl_respeito },
    { name: 'decl_verdadeiro', text: d.s8.decl_verdadeiro },
  ]
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s8.section} title={d.s8.title} />
      <div className="grid grid-cols-1 gap-4">
        <Select label={d.s8.pendencia_judicial} name="pendencia_judicial" required
          defaultValue={data?.pendencia_judicial}
          options={[{ value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no }]}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setPendencia(e.target.value === 'sim')} />
        {pendencia && (
          <TextArea label={d.s8.pendencia_judicial_desc} name="pendencia_judicial_descricao"
            defaultValue={data?.pendencia_judicial_descricao} required rows={3} />
        )}

        <div className="space-y-2 mt-2">
          {decls.map(decl => (
            <div key={decl.name} className="rounded-xl border border-gray-100 hover:border-amber-200">
              <label className="flex items-start gap-3 p-3 cursor-pointer">
                <input type="checkbox" name={decl.name} value="sim"
                  defaultChecked={data?.[decl.name] === 'sim'}
                  required className="mt-0.5 accent-amber-600 flex-shrink-0" />
                <span className="text-sm text-gray-700">{decl.text}</span>
              </label>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function S9Financeiro({ data, isUpdatingExisting }: { data?: Record<string, string>; isUpdatingExisting?: boolean }) {
  const d = useContext(DictCtx)
  const [temApoio, setTemApoio] = useState(data?.tem_apoio_financeiro === 'sim' || data?.tem_apoio_financeiro === 'parcialmente')
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s9.section} title={d.s9.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Select label={d.s9.apoio_financeiro} name="tem_apoio_financeiro" required
            defaultValue={data?.tem_apoio_financeiro}
            options={[
              { value: 'sim', label: d.opts.yes }, { value: 'parcialmente', label: d.opts.partially }, { value: 'nao', label: d.opts.no },
            ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setTemApoio(e.target.value === 'sim' || e.target.value === 'parcialmente')} />
        </div>
        {temApoio && (
          <div className="sm:col-span-2">
            <TextArea label={d.s9.apoio_qual} name="apoio_financeiro_descricao"
              defaultValue={data?.apoio_financeiro_descricao} required rows={3}
              placeholder={d.s9.apoio_qual_ph} />
          </div>
        )}
        <div className="sm:col-span-2">
          <TextArea label={d.s9.situacao_financeira} name="situacao_financeira"
            defaultValue={data?.situacao_financeira} required rows={4}
            placeholder={isUpdatingExisting ? d.s9.situacao_financeira_ph_update : d.s9.situacao_financeira_ph} />
        </div>
        <div className="sm:col-span-2">
          <Select label={d.s9.tem_dividas} name="tem_dividas" defaultValue={data?.tem_dividas} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} />
        </div>
      </div>
    </div>
  )
}

function S10DocumentosAceite({ data, isBrazilian, estadoCivil, temPassaporte, sexo, isMinor, documentUrls }: {
  data?: Record<string, string>; isBrazilian: boolean; estadoCivil: string; temPassaporte: boolean; sexo?: string
  isMinor: boolean; documentUrls?: DocumentUrls
}) {
  const d = useContext(DictCtx)
  const readm = useContext(ReadmCtx)
  // RG e CNH ficam os dois visíveis (não é mais uma escolha por botão) — o
  // que importa é ter pelo menos um completo. Assim que um dos dois estiver
  // anexado, o outro vira opcional (o badge e a validação do "Próximo"
  // reagem em tempo real via esse estado local; a validação de fato — pra
  // cobrir também o que já veio salvo de uma visita anterior — mora no
  // handleNext do componente pai, que já tem acesso a documentUrls).
  const [hasRgFrente, setHasRgFrente] = useState(!!documentUrls?.doc_rg_frente)
  const [hasRgVerso, setHasRgVerso] = useState(!!documentUrls?.doc_rg_verso)
  const [hasCnh, setHasCnh] = useState(!!documentUrls?.doc_cnh)
  // Certidão de casamento agora só é pedida aqui (não mais na Seção 3 —
  // lá só avisa que vai ser pedida aqui). Mesmo padrão de "não tenho em
  // mãos agora" que existia lá: skip com motivo obrigatório em vez de
  // bloquear o avanço da última seção.
  const [certidaoSkipped, setCertidaoSkipped] = useState(!!data?.certidao_casamento_skip_reason)
  // Atestado da PF: obrigatório para brasileiro, e quem anexa é a própria
  // pessoa (ninguém coloca os dados dela melhor do que ela). Se tiver
  // dificuldade, marca que precisa de ajuda e conta o que houve: o pedido
  // chega ao DH na verificação de antecedentes (seedDefaultBackgroundChecks).
  const [pfAjuda, setPfAjuda] = useState(data?.antecedentes_pf_ajuda === 'sim')
  const rgCompleta = hasRgFrente && hasRgVerso
  const rgObrigatoria = !hasCnh
  const cnhObrigatoria = !rgCompleta

  type DocDef = {
    name: string; label: string; required: boolean; icon: 'foto' | 'id'; hint?: string
    onFileChange?: (f: File | null) => void
    // RG e CNH têm required "OU" entre si (satisfazer um dos dois basta) —
    // o atributo required nativo do <input> não sabe expressar isso (ele
    // bloquearia o envio exigindo AMBOS ao mesmo tempo). Por isso esses dois
    // grupos não usam o required nativo; a validação de fato roda no
    // handleNext do componente pai. O badge "Obrigatório/Opcional" continua
    // refletindo `required` normalmente, só a checagem do navegador que fica
    // de fora pra esses casos.
    noNativeRequired?: boolean
    /** Reduz o arquivo no aparelho antes do envio e manda a miniatura junto. */
    compress?: boolean
  }
  // A página se ajusta ao que a pessoa já respondeu nas seções anteriores:
  // passaporte só entra aqui (e, se entrar, é obrigatório) se ela já tiver
  // informado o número dele na seção 2 — não faz sentido pedir upload de um
  // documento que ela disse não ter. Estrangeiro sempre precisa do
  // passaporte. Certidão de casamento só aparece pra quem se declarou
  // casado(a), e aí é obrigatória (não "se aplicável" — já filtramos por
  // quem realmente precisa dela).
  const docsRg: DocDef[] = isBrazilian ? [
    { name: 'doc_rg_frente', label: d.s10.doc_rg_frente, required: rgObrigatoria, icon: 'id', noNativeRequired: true, onFileChange: f => setHasRgFrente(!!f) },
    { name: 'doc_rg_verso', label: d.s10.doc_rg_verso, required: rgObrigatoria, icon: 'id', noNativeRequired: true, onFileChange: f => setHasRgVerso(!!f) },
  ] : []
  const docsCnh: DocDef[] = isBrazilian ? [
    { name: 'doc_cnh', label: d.s10.doc_cnh, required: cnhObrigatoria, icon: 'id', noNativeRequired: true, onFileChange: f => setHasCnh(!!f) },
  ] : []
  const docsOutros: DocDef[] = [
    ...(isBrazilian && temPassaporte ? [{ name: 'doc_passaporte', label: d.s10.doc_passaporte, required: true, icon: 'id' as const }] : []),
    ...(!isBrazilian ? [
      { name: 'doc_passaporte', label: d.s10.doc_passaporte, required: true, icon: 'id' as const },
      { name: 'doc_id_outro', label: d.s10.doc_id_outro, required: false, icon: 'id' as const, hint: d.s10.doc_id_outro_hint },
      { name: 'doc_antecedentes_exterior', label: d.s10.doc_antecedentes_exterior, required: false, icon: 'id' as const, hint: d.s10.doc_antecedentes_exterior_hint, compress: true },
    ] : []),
    ...(isMinor ? [
      { name: 'doc_autorizacao_responsavel', label: d.s10.doc_autorizacao_responsavel, required: false, icon: 'id' as const, hint: d.s10.doc_autorizacao_responsavel_hint },
    ] : []),
  ]

  function renderDoc(doc: DocDef) {
    return (
      <div key={doc.name} className="min-w-0">
        {doc.hint && <p className="text-xs text-gray-400 mb-1.5 px-1">{doc.hint}</p>}
        <FileInputField name={doc.name} accept="image/jpeg,image/png,image/webp,application/pdf"
          required={doc.noNativeRequired ? false : doc.required} tone="amber" onFileChange={doc.onFileChange}
          compress={doc.compress} compressingLabel={d.s10.doc_compressing}
          icon={doc.icon === 'foto' ? <Camera size={16} aria-hidden /> : <IdCard size={16} aria-hidden />}
          title={doc.label}
          badgeLabel={doc.required ? d.nav.doc_required : d.nav.doc_optional}
          readyLabel={d.nav.doc_ready}
          dropLabel={doc.icon === 'foto' ? d.s10.foto_drop_label : d.nav.doc_drop_generic}
          dropHint={d.nav.doc_drop_hint} attachedLabel={d.nav.doc_attached}
          changeLabel={d.nav.change_file} removeLabel={d.nav.remove_file}
          modelGraphic={doc.icon === 'foto' ? <PhotoFramingGuide sexo={sexo} caption={d.nav.photo_model_caption} /> : undefined}
          crop={doc.icon === 'foto' ? {
            aspect: 3 / 4, title: d.nav.crop_title, zoomLabel: d.nav.crop_zoom_label,
            confirmLabel: d.nav.crop_confirm_label, cancelLabel: d.nav.crop_cancel_label,
            errorLabel: d.nav.crop_error_label, editLabel: d.nav.crop_edit_label,
          } : undefined}
          existingFileUrl={documentUrls?.[doc.name]?.url}
          existingFileName={documentUrls?.[doc.name]?.name}
          existingFileType={documentUrls?.[doc.name]?.type}
          existingFileSize={documentUrls?.[doc.name]?.size} />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <SectionTitle number={d.s10.section} title={d.s10.title} />

      <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-sm text-amber-800 leading-relaxed">
        {d.s10.docs_intro}
      </div>

      {isMinor && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-3">
          <div>
            <p className="text-sm font-bold text-red-800">{d.s10.menor_aviso_titulo}</p>
            <p className="text-sm text-red-700 leading-relaxed mt-0.5">{d.s10.menor_aviso_texto}</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label={d.s10.responsavel_nome} name="responsavel_nome" defaultValue={data?.responsavel_nome} required />
            <Field label={d.s10.responsavel_email} name="responsavel_email" type="email" defaultValue={data?.responsavel_email} required />
            <InternationalPhoneField phoneName="responsavel_telefone" countryName="responsavel_telefone_country"
              label={d.s10.responsavel_telefone} defaultCountryIso="BR"
              defaultPhone={data?.responsavel_telefone} required />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4">
        {renderDoc({ name: 'doc_foto', label: d.s10.doc_foto, required: true, icon: 'foto' })}

        {docsRg.length > 0 && (
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">{d.s10.doc_tipo_rg}</p>
            <div className="grid grid-cols-1 gap-4">{docsRg.map(renderDoc)}</div>
          </div>
        )}
        {docsCnh.length > 0 && (
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">{d.s10.doc_tipo_cnh}</p>
            <div className="grid grid-cols-1 gap-4">{docsCnh.map(renderDoc)}</div>
          </div>
        )}
        {docsOutros.map(renderDoc)}

        {estadoCivil === 'casado' && (
          <div className="min-w-0">
            {!certidaoSkipped && (
              <FileInputField name="doc_certidao_casamento" accept="image/jpeg,image/png,image/webp,application/pdf"
                required tone="amber" icon={<IdCard size={16} aria-hidden />}
                title={d.s3.certidao_casamento} badgeLabel={d.nav.doc_required} readyLabel={d.nav.doc_ready}
                dropLabel={d.nav.doc_drop_generic} dropHint={d.nav.doc_drop_hint} attachedLabel={d.nav.doc_attached}
                changeLabel={d.nav.change_file} removeLabel={d.nav.remove_file}
                existingFileUrl={documentUrls?.doc_certidao_casamento?.url}
                existingFileName={documentUrls?.doc_certidao_casamento?.name}
                existingFileType={documentUrls?.doc_certidao_casamento?.type}
                existingFileSize={documentUrls?.doc_certidao_casamento?.size} />
            )}
            <label className="flex items-start gap-2 mt-2 text-xs text-gray-600">
              <input type="checkbox" className="mt-0.5" checked={certidaoSkipped}
                onChange={e => setCertidaoSkipped(e.target.checked)} />
              {d.s3.certidao_casamento_skip_label}
            </label>
            {certidaoSkipped && (
              <div className="mt-2">
                <TextArea label={d.s3.certidao_casamento_skip_reason} name="certidao_casamento_skip_reason"
                  defaultValue={data?.certidao_casamento_skip_reason} required rows={2}
                  placeholder={d.s3.certidao_casamento_skip_reason_ph} />
              </div>
            )}
          </div>
        )}

        {renderDoc({ name: 'doc_outro_extra', label: d.s10.doc_outro_extra, required: false, icon: 'id' })}

        <p className="text-xs text-gray-400 -mt-1">{d.s10.doc_hint_generic}</p>

        {/* Atestado de bons antecedentes da PF, por último: a própria pessoa
            tira e anexa (obrigatório) ou pede ajuda ao DH. O arquivo vai
            direto para a verificação de antecedentes da inscrição, ver
            seedDefaultBackgroundChecks. */}
        {isBrazilian && (
          <div className="min-w-0 space-y-2 rounded-xl border border-gray-200 bg-gray-50/60 p-3">
            <p className="text-xs leading-relaxed text-gray-600">{d.s10.doc_antecedentes_pf_intro}</p>
            <a href={PF_CERTIDAO_URL} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50">
              {d.s10.doc_antecedentes_pf_link} <ExternalLink size={13} aria-hidden />
            </a>
            <details className="text-xs text-gray-600">
              <summary className="cursor-pointer py-1 font-medium text-gray-700">{d.s10.doc_antecedentes_pf_passos_titulo}</summary>
              <ol className="mt-1 list-decimal space-y-1 pl-5 leading-relaxed">
                <li>{d.s10.doc_antecedentes_pf_passo1}</li>
                <li>{d.s10.doc_antecedentes_pf_passo2}</li>
                <li>{d.s10.doc_antecedentes_pf_passo3}</li>
                <li>{d.s10.doc_antecedentes_pf_passo4}</li>
              </ol>
              <p className="mt-1.5 text-gray-500">{d.s10.doc_antecedentes_pf_problema}</p>
            </details>
            {!pfAjuda && renderDoc({ name: 'doc_antecedentes_pf', label: d.s10.doc_antecedentes_pf, required: true, icon: 'id', compress: true })}
            <label className="flex min-h-[24px] items-start gap-2 text-xs text-gray-600">
              <input type="checkbox" className="mt-0.5" checked={pfAjuda}
                onChange={e => setPfAjuda(e.target.checked)} />
              {d.s10.doc_antecedentes_pf_ajuda_label}
            </label>
            {/* Vai sempre (sim/nao): a seção salva por cima do que já estava, e
                desmarcar precisa apagar o pedido de antes. */}
            <input type="hidden" name="antecedentes_pf_ajuda" value={pfAjuda ? 'sim' : 'nao'} />
            {pfAjuda && (
              <>
                <TextArea label={d.s10.doc_antecedentes_pf_ajuda_motivo} name="antecedentes_pf_ajuda_motivo"
                  defaultValue={data?.antecedentes_pf_ajuda_motivo} required rows={2}
                  placeholder={d.s10.doc_antecedentes_pf_ajuda_motivo_ph} />
              </>
            )}
          </div>
        )}
      </div>

      {!!readm?.documentos?.length && (
        <ReviewConfirm name="readm_documentos_revisados" title={d.readmission.docs_title}
          body={d.readmission.docs_body} label={d.readmission.docs_confirm}
          checked={data?.readm_documentos_revisados === 'sim'} />
      )}

      <div className="mt-6 space-y-3">
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-4">
          <h3 className="font-semibold text-gray-900 text-sm mb-2">{d.s10.lgpd_heading}</h3>
          <p className="text-xs text-gray-600 leading-relaxed">
            {d.s10.lgpd_text}
          </p>
        </div>
        <label className="flex items-start gap-3 p-4 rounded-xl border border-amber-200 bg-amber-50 cursor-pointer">
          <input type="checkbox" name="aceite_lgpd" value="sim" required
            defaultChecked={data?.aceite_lgpd === 'sim'}
            className="mt-0.5 accent-amber-600 flex-shrink-0" />
          <span className="text-sm font-semibold text-amber-800">
            {d.s10.lgpd_checkbox}
          </span>
        </label>
        <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-100 cursor-pointer hover:border-amber-200">
          <input type="checkbox" name="aceite_historico_instituicoes" value="sim" required
            defaultChecked={data?.aceite_historico_instituicoes === 'sim'}
            className="mt-0.5 accent-amber-600 flex-shrink-0" />
          <span className="text-sm text-gray-700">{d.s10.historico_consent}</span>
        </label>
        {!isMinor && (
          <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-100 cursor-pointer hover:border-amber-200">
            <input type="checkbox" name="maior_18" value="sim" required
              defaultChecked={data?.maior_18 === 'sim'}
              className="mt-0.5 accent-amber-600 flex-shrink-0" />
            <span className="text-sm text-gray-700">{d.s10.maior_18}</span>
          </label>
        )}
        <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-100 cursor-pointer hover:border-amber-200">
          <input type="checkbox" name="decl_ciencia_verificacao" value="sim" required
            defaultChecked={data?.decl_ciencia_verificacao === 'sim'}
            className="mt-0.5 accent-amber-600 flex-shrink-0" />
          <span className="text-sm text-gray-700">
            {d.s10.decl_ciencia_verificacao}
          </span>
        </label>
      </div>
    </div>
  )
}

// ── Tela de sucesso ──────────────────────────────────────────────────────────

// Só aparece pra quem já era obreiro ativo (importado sem email) e acabou
// de completar o próprio cadastro — o login é criado na hora (ver
// finalizarCadastroObreiroImportado em actions.ts), então mostra a senha
// aqui mesmo em vez do fluxo normal de "aguarde a análise" + referências.
function CredentialsScreen({ orgName, credentials, d }: {
  orgName: string; credentials: { email: string; password: string }; d: StaffFormDict
}) {
  const [copied, setCopied] = useState(false)

  async function copiar() {
    await navigator.clipboard.writeText(credentials.password).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 3000)
  }

  return (
    <div className="text-center py-12 px-4 space-y-8">
      <div>
        <HeartHandshake className="size-14 mx-auto mb-4 text-amber-500" />
        <h2 className="text-3xl font-black text-gray-900 mb-3">Cadastro completo!</h2>
        <p className="text-gray-600 max-w-md mx-auto text-base leading-relaxed">
          {tStaff(d.submitted.body, { org: orgName })} Seu acesso já está liberado — use os dados abaixo pra entrar.
        </p>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-left max-w-md mx-auto space-y-4">
        <h3 className="font-bold text-gray-900 text-center flex items-center justify-center gap-2">
          <KeyRound className="size-4" /> Seu acesso
        </h3>
        <div className="bg-white border border-amber-200 rounded-xl px-4 py-3 space-y-1">
          <p className="text-xs text-gray-500">Email</p>
          <p className="text-sm font-semibold text-gray-900 break-all">{credentials.email}</p>
        </div>
        <div className="bg-white border border-amber-200 rounded-xl px-4 py-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-xs text-gray-500">Senha</p>
            <p className="text-sm font-semibold text-gray-900">{credentials.password}</p>
          </div>
          <button onClick={copiar} className="shrink-0 flex items-center gap-1 text-xs font-semibold text-amber-600 hover:text-amber-800">
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
        </div>
        <p className="text-xs text-gray-500 text-center">
          No primeiro acesso, o sistema vai pedir pra você trocar essa senha.
        </p>
        <Link href="/login"
          className="block w-full py-3 px-4 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-xl transition-colors text-sm text-center">
          Fazer login
        </Link>
      </div>
    </div>
  )
}

function SubmittedScreen({ slug, applicationId, orgName, d, isUpdatingExisting, friendRequired }: {
  slug: string; applicationId: string; orgName: string; d: StaffFormDict; isUpdatingExisting?: boolean; friendRequired?: boolean
}) {
  const [pastorLink, setPastorLink] = useState<string | null>(null)
  const [amigoLink, setAmigoLink] = useState<string | null>(null)
  const [loadingPastor, setLoadingPastor] = useState(false)
  const [loadingAmigo, setLoadingAmigo] = useState(false)
  const [copied, setCopied] = useState<'pastor' | 'amigo' | null>(null)

  async function gerarLink(tipo: 'pastor' | 'amigo') {
    if (tipo === 'pastor') setLoadingPastor(true)
    else setLoadingAmigo(true)
    try {
      const result = await gerarLinkReferenciaObreiro(slug, applicationId, tipo)
      if ('url' in result && result.url) {
        const url = result.url
        if (tipo === 'pastor') setPastorLink(url)
        else setAmigoLink(url)
        await navigator.clipboard.writeText(url).catch(() => {})
        setCopied(tipo)
        setTimeout(() => setCopied(null), 3000)
      }
    } catch { /* ignore */ }
    if (tipo === 'pastor') setLoadingPastor(false)
    else setLoadingAmigo(false)
  }

  async function copyLink(link: string, tipo: 'pastor' | 'amigo') {
    await navigator.clipboard.writeText(link).catch(() => {})
    setCopied(tipo)
    setTimeout(() => setCopied(null), 3000)
  }

  return (
    <div className="text-center py-12 px-4 space-y-8">
      <div>
        <HeartHandshake className="size-14 mx-auto mb-4 text-amber-500" />
        <h2 className="text-3xl font-black text-gray-900 mb-3">
          {isUpdatingExisting ? d.submitted.title_update : d.submitted.title}
        </h2>
        <p className="text-gray-600 max-w-md mx-auto text-base leading-relaxed">
          {isUpdatingExisting ? d.submitted.body_update : tStaff(d.submitted.body, { org: orgName })}
        </p>
        {isUpdatingExisting && (
          <Link href={`/${slug}`}
            className="inline-block mt-6 py-3 px-8 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-xl transition-colors text-sm">
            {d.submitted.back_to_home}
          </Link>
        )}
      </div>

      {!isUpdatingExisting && (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-left max-w-md mx-auto space-y-4">
        <h3 className="font-bold text-gray-900 text-center">{d.submitted.next_title}</h3>
        <p className="text-sm text-gray-600 text-center">
          {friendRequired ? d.submitted.next_body_friend : d.submitted.next_body}
        </p>

        <div className="space-y-2">
          <button onClick={() => gerarLink('pastor')} disabled={loadingPastor}
            className="w-full py-3 px-4 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold rounded-xl transition-colors text-sm">
            {loadingPastor ? d.submitted.generating : pastorLink ? d.submitted.new_pastor : d.submitted.gen_pastor}
          </button>
          {pastorLink && (
            <div className="flex items-center gap-2 bg-white border border-amber-200 rounded-xl px-3 py-2">
              <input readOnly value={pastorLink}
                className="flex-1 text-xs text-gray-600 bg-transparent outline-none truncate" />
              <button onClick={() => copyLink(pastorLink, 'pastor')}
                className="text-xs font-semibold text-amber-600 hover:text-amber-800 whitespace-nowrap">
                {copied === 'pastor' ? d.submitted.copied : d.submitted.copy}
              </button>
            </div>
          )}
        </div>

        {friendRequired && <div className="space-y-2">
          <button onClick={() => gerarLink('amigo')} disabled={loadingAmigo}
            className="w-full py-3 px-4 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white font-semibold rounded-xl transition-colors text-sm">
            {loadingAmigo ? d.submitted.generating : amigoLink ? d.submitted.new_friend : d.submitted.gen_friend}
          </button>
          {amigoLink && (
            <div className="flex items-center gap-2 bg-white border border-purple-200 rounded-xl px-3 py-2">
              <input readOnly value={amigoLink}
                className="flex-1 text-xs text-gray-600 bg-transparent outline-none truncate" />
              <button onClick={() => copyLink(amigoLink, 'amigo')}
                className="text-xs font-semibold text-purple-600 hover:text-purple-800 whitespace-nowrap">
                {copied === 'amigo' ? d.submitted.copied : d.submitted.copy}
              </button>
            </div>
          )}
        </div>}

        <p className="text-xs text-gray-400 text-center">{d.submitted.link_hint}</p>
      </div>
      )}
    </div>
  )
}

// ── Main component ───────────────────────────────────────────────────────────

type SectionDef = { id: number; component: React.ReactNode }

export function FormularioObreiro({
  slug, token, applicationId, orgName, ministryId, ministries,
  prefill, initialSection = 1, initialData, initialLang, printMode, documents = [], documentUrls,
  canExit = true, isUpdatingExisting = false, readmission = null,
  friendRequired = false, friendMissing = false, sectionIncomplete = false, leaderReferenceRequired = true,
}: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [lang, setLangState] = useState<StaffLang>(normalizeStaffLang(initialLang ?? prefill?.idioma))
  const d = getStaffFormDict(lang)

  function setLang(l: StaffLang) {
    setLangState(l)
    const params = new URLSearchParams(searchParams.toString())
    params.set('lang', l)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  const hasDocuments = documents.length > 0
  const [docsComplete, setDocsComplete] = useState(documents.every(doc => doc.status !== 'pendente'))
  const [current, setCurrent] = useState(initialSection === DOCS_SECTION && !hasDocuments ? 10 : initialSection)
  const [saving, setSaving] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null)
  const [error, setError] = useState(friendMissing ? d.s4.amigo_missing_error : sectionIncomplete ? d.nav.section_incomplete : '')
  // Assinou tudo: o aviso "falta assinar" não vale mais.
  useEffect(() => { if (docsComplete) setError('') }, [docsComplete])
  const [validationAttempted, setValidationAttempted] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  // Some sozinho assim que os campos ficam todos válidos de novo — sem
  // isso, quem corrige o campo errado mas não clica em "Avançar" de novo
  // (ou corrige um campo que não era o problema) fica vendo a mensagem
  // antiga, achando que nada mudou.
  useEffect(() => {
    if (!validationAttempted) return
    const form = formRef.current
    if (!form) return
    const recheck = () => {
      if (form.checkValidity()) {
        setValidationAttempted(false)
        setError('')
      }
    }
    form.addEventListener('input', recheck)
    form.addEventListener('change', recheck)
    return () => {
      form.removeEventListener('input', recheck)
      form.removeEventListener('change', recheck)
    }
  }, [validationAttempted])

  const [localData, setLocalData] = useState<Record<string, Record<string, string>>>(
    (initialData ?? {}) as Record<string, Record<string, string>>
  )

  const [isBrazilian, setIsBrazilian] = useState(
    (localData.s2 as Record<string, string> | undefined)?.is_brasileiro !== 'nao'
  )

  const sections: SectionDef[] = [
    { id: 1, component: <S1Email prefill={prefill} data={localData.s1} /> },
    { id: 2, component: <S2Dados prefill={prefill} data={localData.s2} onNationalityChange={setIsBrazilian} orgName={orgName} /> },
    { id: 3, component: <S3Familia data={localData.s3} estadoCivilS2={localData.s2?.estado_civil} isUpdatingExisting={isUpdatingExisting} /> },
    { id: 4, component: <S4Igreja data={localData.s4} isUpdatingExisting={isUpdatingExisting} friendRequired={friendRequired} leaderReferenceRequired={leaderReferenceRequired} /> },
    { id: 5, component: <S5Experiencia data={localData.s5} church={localData.s4} isUpdatingExisting={isUpdatingExisting}
      askReference={leaderReferenceRequired && !isUpdatingExisting} /> },
    { id: 6, component: <S6ServirBase data={localData.s6} ministries={ministries} ministryId={ministryId} isUpdatingExisting={isUpdatingExisting} /> },
    { id: 7, component: <S7Saude data={localData.s7} documentUrls={documentUrls} /> },
    { id: 8, component: <S8Legal data={localData.s8} /> },
    { id: 9, component: <S9Financeiro data={localData.s9} isUpdatingExisting={isUpdatingExisting} /> },
    {
      id: 10, component: <S10DocumentosAceite data={localData.s10}
        isBrazilian={isBrazilian}
        estadoCivil={localData.s2?.estado_civil ?? localData.s3?.estado_civil_atual ?? ''}
        temPassaporte={!!localData.s2?.passaporte?.trim()}
        sexo={localData.s2?.sexo}
        isMinor={(anosDesde(localData.s2?.data_nascimento ?? '') ?? 99) < 18}
        documentUrls={documentUrls} />,
    },
    ...(hasDocuments ? [{
      id: DOCS_SECTION, component: (
        <div className="space-y-4">
          <SectionTitle number={d.s10.section.replace('10', String(DOCS_SECTION))} title={getOrgDocDict(lang).section_title} />
          {printMode ? <DocumentsPrintList documents={documents} /> : (
            <>
              <p className="text-sm text-gray-600">{getOrgDocDict(lang).intro}</p>
              <DocumentsToSign source={{ tipo: 'obreiro', slug, token }} documents={documents} lang={lang} tone="amber"
                defaultName={localData.s2?.nome ?? prefill?.nome} defaultCpf={localData.s2?.cpf}
                foreigner={localData.s2?.is_brasileiro === 'nao'}
                isMinor={(anosDesde(localData.s2?.data_nascimento ?? '') ?? 99) < 18}
                onProgress={setDocsComplete} />
            </>
          )}
        </div>
      ),
    }] : []),
  ]

  if (printMode) {
    return (
      <DictCtx.Provider value={d}>
      <div>
        <div className="print:hidden mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-sm text-amber-800">
            Versão para preenchimento à mão — imprima e devolva à equipe por outro meio.
          </p>
          <button type="button" onClick={() => window.print()}
            className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold transition-colors">
            Baixar PDF (imprimir)
          </button>
        </div>
        <div className="space-y-8">
          {sections.map(s => (
            <div key={s.id} className="pb-8 border-b border-gray-100 last:border-0 break-inside-avoid-page">
              {s.component}
            </div>
          ))}
        </div>
      </div>
      </DictCtx.Provider>
    )
  }

  const currentIndex = sections.findIndex(s => s.id === current)
  const isLast = currentIndex === sections.length - 1
  const progress = Math.round(((currentIndex + 1) / sections.length) * 100)

  async function handleBack() {
    if (currentIndex === 0) return
    const target = sections[currentIndex - 1].id
    setSaving(true)
    try {
      if (sections[currentIndex].id === DOCS_SECTION) {
        await irParaSecaoObreiro(slug, token, target).catch(() => {})
      } else if (formRef.current) {
        const fd = new FormData(formRef.current)
        const dataRecord: Record<string, string> = {}
        fd.forEach((v, k) => { if (typeof v === 'string') dataRecord[k] = v })
        setLocalData(prev => withSection(prev, sections[currentIndex].id, dataRecord))
        if (SECTIONS_COM_ARQUIVO.has(sections[currentIndex].id)) {
          await salvarSecaoObreiroComArquivos(slug, token, sections[currentIndex].id, fd, target).catch(() => {})
        } else {
          await salvarSecaoObreiro(slug, token, sections[currentIndex].id, dataRecord, target).catch(() => {})
        }
      }
      setCurrent(target)
      setValidationAttempted(false)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setSaving(false)
    }
  }

  async function submitForm() {
    const submitResult = await enviarFormularioObreiro(slug, token)
    if ('error' in submitResult) {
      if (submitResult.section) setCurrent(submitResult.section)
      // Documento publicado enquanto a pessoa preenchia: recarrega para a etapa aparecer.
      if (submitResult.section === DOCS_SECTION) {
        await irParaSecaoObreiro(slug, token, DOCS_SECTION)
        window.location.reload()
      }
      if (submitResult.incomplete) {
        window.scrollTo({ top: 0, behavior: 'smooth' })
        throw new Error(d.nav.section_incomplete)
      }
      throw new Error(submitResult.error)
    }
    if (submitResult.credentials) setCredentials(submitResult.credentials)
    setSubmitted(true)
  }

  async function handleNext(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget

    // Etapa das assinaturas: nada a salvar aqui, cada assinatura já foi registrada.
    if (sections[currentIndex].id === DOCS_SECTION) {
      if (!docsComplete) { setError(getOrgDocDict(lang).missing_error); return }
      setSaving(true)
      setError('')
      try {
        await submitForm()
      } catch (err) {
        setError(err instanceof Error ? err.message : d.nav.error_save)
      } finally {
        setSaving(false)
      }
      return
    }

    // Validação nativa (`required`) sem o balão do navegador — sem
    // tradução (segue o idioma do SO, não o do formulário) e sem indicar
    // qual campo é. Em vez de reportValidity() (que mostraria o balão),
    // rolamos até o primeiro campo inválido e destacamos todos em
    // vermelho via CSS (:invalid, ver classe validate-attempted no form).
    if (!form.checkValidity()) {
      setValidationAttempted(true)
      setError(d.nav.error_required_field)
      const firstInvalid = form.querySelector<HTMLElement>(':invalid')
      firstInvalid?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      // Atraso pra não brigar com a rolagem suave em andamento — focar no
      // meio da animação interrompe o scrollIntoView em alguns navegadores
      // mobile, dando a impressão de que o clique não fez nada.
      setTimeout(() => firstInvalid?.focus({ preventScroll: true }), 400)
      return
    }
    setValidationAttempted(false)

    setSaving(true)
    setError('')
    try {
      const fd = new FormData(e.currentTarget)

      if (sections[currentIndex].id === 2) {
        setIsBrazilian(fd.get('is_brasileiro') !== 'nao')
      }

      if (sections[currentIndex].id === 10 && isBrazilian) {
        // RG (frente + verso) OU CNH — pelo menos um dos dois completo,
        // seja porque veio nesse envio (fd) ou já estava salvo de uma
        // visita anterior (documentUrls) e não foi marcado pra remoção.
        const hasDoc = (key: string) => {
          const file = fd.get(key)
          if (file instanceof File && file.size > 0) return true
          if (fd.get(`remove_${key}`) === '1') return false
          return !!documentUrls?.[key]
        }
        const rgOk = hasDoc('doc_rg_frente') && hasDoc('doc_rg_verso')
        const cnhOk = hasDoc('doc_cnh')
        if (!rgOk && !cnhOk) {
          setError(d.s10.doc_id_required_error)
          setSaving(false)
          return
        }
        if (!hasDoc('doc_antecedentes_pf') && fd.get('antecedentes_pf_ajuda') !== 'sim') {
          setError(d.s10.doc_antecedentes_pf_required_error)
          setSaving(false)
          return
        }
      }

      const dataRecord: Record<string, string> = {}
      fd.forEach((v, k) => { if (typeof v === 'string') dataRecord[k] = v })
      const target = isLast ? sections[currentIndex].id : sections[currentIndex + 1].id
      const saveResult = SECTIONS_COM_ARQUIVO.has(sections[currentIndex].id)
        ? await salvarSecaoObreiroComArquivos(slug, token, sections[currentIndex].id, fd, target)
        : await salvarSecaoObreiro(slug, token, sections[currentIndex].id, dataRecord, target)
      if (!('error' in saveResult)) {
        setLocalData(prev => withSection(prev, sections[currentIndex].id, dataRecord))
      }
      if ('missing' in saveResult && saveResult.missing) {
        const first = form.querySelector<HTMLElement>(`[data-field="${saveResult.missing[0]}"], [name="${saveResult.missing[0]}"]`)
        first?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        throw new Error(d.nav.error_required_field)
      }
      if ('error' in saveResult) throw new Error(saveResult.error)

      if (isLast) {
        await submitForm()
      } else {
        setCurrent(sections[currentIndex + 1].id)
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : d.nav.error_save)
    } finally {
      setSaving(false)
    }
  }

  if (submitted) {
    if (credentials) return <CredentialsScreen orgName={orgName} credentials={credentials} d={d} />
    return <SubmittedScreen slug={slug} applicationId={applicationId} orgName={orgName} d={d} isUpdatingExisting={isUpdatingExisting} friendRequired={friendRequired} />
  }

  return (
    <DictCtx.Provider value={d}>
    <ReadmCtx.Provider value={readmission}>
    <div>
      <div className="sticky top-0 z-20 -mx-4 sm:-mx-6 md:-mx-8 -mt-4 sm:-mt-6 md:-mt-8 px-4 sm:px-6 md:px-8 pt-4 sm:pt-6 md:pt-8 pb-3 bg-white/95 backdrop-blur-sm rounded-t-2xl border-b border-gray-100 mb-6">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-gray-500">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-50 text-amber-600 font-bold text-[11px]">
              {currentIndex + 1}
            </span>
            {tStaff(d.nav.section_of, { n: String(currentIndex + 1), total: String(sections.length) })}
          </span>
          <div className="flex items-center gap-3">
            <LangSwitcher lang={lang} onChange={l => setLang(l as StaffLang)} tone="amber" />
            {canExit && (
              <ConfirmDialog
                title={d.nav.exit_confirm_title}
                message={d.nav.exit_confirm_message}
                confirmLabel={d.nav.exit_confirm_confirm}
                cancelLabel={d.nav.exit_confirm_cancel}
                variant="warning"
                onConfirm={() => router.push(`/${slug}`)}
              >
                {/* Antes era um texto cinza discreto do lado dos botões
                    coloridos de idioma — passava despercebido (achavam que
                    não tinha como sair sem terminar). Vira um botão com
                    borda, do mesmo peso visual dos outros. */}
                <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-gray-700 border border-gray-200 hover:border-gray-300 rounded-full px-2.5 py-1 transition-colors">
                  <LogOut className="size-3.5" aria-hidden />
                  {d.nav.exit}
                </button>
              </ConfirmDialog>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] text-gray-400">{d.langSwitcher.label}</span>
          <span className="text-xs font-bold text-amber-600">{progress}%</span>
        </div>
        <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
          <div className="h-full bg-amber-500 rounded-full transition-all duration-500"
            style={{ width: `${progress}%` }} />
        </div>
      </div>

      <form
        ref={formRef}
        onSubmit={handleNext}
        noValidate
        className={`space-y-6 pb-24 ${validationAttempted ? 'validate-attempted' : ''}`}
      >
        <style jsx global>{`
          form.validate-attempted :invalid {
            border-color: #ef4444 !important;
            background-color: #fef2f2;
          }
        `}</style>
        {sections[currentIndex].component}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            {error}
          </div>
        )}
        {/* Mantém o Enter dentro de um campo submetendo a seção — o botão
            visível fica fora do form (barra fixa), então sem isso o form
            perderia o envio implícito por teclado. */}
        <button type="submit" className="sr-only" aria-hidden="true" tabIndex={-1} />
      </form>

      <div className="fixed inset-x-0 bottom-0 z-30 bg-white/95 backdrop-blur-sm border-t border-gray-100">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-3">
          {currentIndex > 0 ? (
            <button type="button" onClick={handleBack} disabled={saving}
              className="px-5 py-2.5 text-sm font-semibold text-gray-600 hover:text-gray-900 border border-gray-200 rounded-xl hover:bg-gray-50 disabled:opacity-60 transition-colors text-center shrink-0">
              {saving ? d.nav.saving : d.nav.back}
            </button>
          ) : <div className="hidden sm:block" />}

          <button type="button" onClick={() => formRef.current?.requestSubmit()} disabled={saving}
            className="flex-1 px-8 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors text-center">
            {saving ? d.nav.saving : isLast ? d.nav.submit : d.nav.next}
          </button>
        </div>
      </div>
    </div>
    </ReadmCtx.Provider>
    </DictCtx.Provider>
  )
}
