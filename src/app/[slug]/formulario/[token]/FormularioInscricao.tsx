'use client'

import { useRef, useState, useEffect, useContext, createContext, useMemo } from 'react'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import { getFormDict, normalizeLang, t } from '@/lib/i18n/forms'
import type { FormDict, Lang } from '@/lib/i18n/forms'
import { HeartHandshake, Camera, IdCard, FileText, LogOut, Copy, Check, Loader2 } from 'lucide-react'
import { ptDict } from '@/lib/i18n/forms'
import { orgShortName } from '@/lib/orgShortName'
import { LangSwitcher } from '@/components/ui/LangSwitcher'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PhotoFramingGuide } from '@/components/ui/PhotoFramingGuide'
import { isDirectEnrollmentType } from '@/lib/schools'
import { DocumentsToSign } from '@/components/org-documents/DocumentsToSign'
import { DocumentsPrintList } from '@/components/org-documents/DocumentsPrintList'
import type { SubjectDocument } from '@/lib/org-documents/pending'
import { getOrgDocDict } from '@/lib/i18n/orgDocuments'
import type { CategoriaHospedagem } from '@/lib/students/classCapacity'
import type { PixInfo } from '@/lib/school/formConfig'
import { AREAS_AUTOAVALIACAO_KEYS } from '@/lib/school/applicationCompletion'
import { canChooseLeader, withStudentSection } from '@/lib/school/studentReference'
import { computeLodgingTotal, formatBRL, type LodgingPricing } from '@/lib/school/lodgingPrice'

// Última etapa: ler e assinar os documentos da instituição (só existe se houver).
const DOCS_SECTION = 17

// ── Contexts ────────────────────────────────────────────────────────────────

// Dictionary context — avoids prop drilling through all 16 sections
const DictCtx = createContext<FormDict>(ptDict)

// Context para campos ocultos — evita prop-drilling em todas as seções
const HiddenCtx = createContext<Set<string>>(new Set())
// Wrapper: oculta o campo se ele estiver na lista de hidden_fields da escola
function H({ id, children }: { id: string; children: React.ReactNode }) {
  const hidden = useContext(HiddenCtx)
  if (hidden.has(id)) return null
  return <>{children}</>
}

// Override de obrigatório/opcional por campo configurável (ver
// src/lib/school/formConfig.ts). Ausência de chave = usa o `required`
// literal já passado no componente (o default do próprio código).
const RequiredCtx = createContext<Record<string, boolean>>({})
// Campo oculto nunca é obrigatório: alguns só somem por CSS (HiddenStyles) e
// continuariam travando o avanço sem a pessoa ver o motivo.
function useRequired(configKey: string | undefined, required: boolean | undefined) {
  const overrides = useContext(RequiredCtx)
  const hidden = useContext(HiddenCtx)
  if (!configKey) return required
  return hidden.has(configKey) ? false : overrides[configKey] ?? required
}
// HiddenStyles: injeta CSS que oculta campos pelo atributo name (para campos sem wrapper H)
function HiddenStyles() {
  const hidden = useContext(HiddenCtx)
  if (!hidden.size) return null
  // Nome do cônjuge fica com o <H>: na hospedagem de casal ele é pedido mesmo oculto.
  const selectors = [...hidden].filter(f => f !== 's5.conjuge_nome').map(f => {
    const field = f.split('.').slice(1).join('.')
    return `[data-field="${field}"]`
  }).join(',')
  return <style>{`${selectors}{display:none!important}`}</style>
}
import { salvarSecao, enviarFormulario, gerarLinkReferencia, anexarComprovante, anexarDocumentos, atualizarSecaoAtual, conferirVagas } from './actions'
import { InternationalPhoneField } from '@/components/ui/InternationalPhoneField'
import { MaskedInput, useMask } from '@/components/ui/MaskedInput'
import { FileInputField } from '@/components/ui/FileInputField'
import { ReceiptCheckNotice } from '@/components/forms/ReceiptCheckNotice'
import { useReceiptCheck } from '@/components/forms/useReceiptCheck'

type Prefill = {
  nome?: string
  email?: string
  telefone?: string
  idioma?: string
}

type DocumentUrls = Record<string, { url: string; name: string; type: string; size?: number }>

type Props = {
  slug: string
  token: string
  applicationId: string
  schoolName: string
  orgName: string
  className?: string
  schoolType?: string | null
  prefill?: Prefill
  initialSection?: number
  initialData?: Record<string, unknown>
  hiddenFields?: string[]
  requiredOverrides?: Record<string, boolean>
  paymentInfo?: string | null
  eventInfo?: string | null
  eventInfoPdfUrl?: string | null
  initialLang?: string
  printMode?: boolean
  /** Documentos da instituição que pedem assinatura. */
  documents?: SubjectDocument[]
  documentUrls?: DocumentUrls
  /** Turma de matrícula direta com cota por categoria: mostra o campo
   * "Categoria de hospedagem" (true = categoria esgotada). Null/ausente = sem campo. */
  lodgingCategories?: Record<CategoriaHospedagem, boolean> | null
  /** Diária da turma — com ela a tela de pagamento calcula o total pela estadia. */
  pricing?: LodgingPricing | null
  pix?: PixInfo | null
  /** Itens de "o que trazer" — aparecem na última seção com aceite obrigatório. */
  lodgingGuidelines?: string[]
  /** Inscrição já enviada, mas sem o comprovante que a escola exige (ex:
   * enviada antes de a escola configurar o pagamento) — o link reenviado
   * pela equipe abre só a tela de pagamento, sem reenviar o formulário. */
  receiptOnly?: boolean
  /** Falso quando a pessoa já adiou o cadastro vezes demais (ver
   * CadastroIncompletoAlert) — nesse ponto o formulário não pode mais ser
   * abandonado, precisa ser concluído pra liberar o resto do sistema. */
  canExit?: boolean
  /** Rascunho reaberto numa seção anterior que ficou incompleta. */
  sectionIncomplete?: boolean
}

// ── Helpers ────────────────────────────────────────────────────────────────

// Sem min/max o <input type="date"> deixa digitar qualquer quantidade de
// dígitos no ano — trava nascimento entre 1900/hoje e chegada/saída até 2100.
const DATE_MIN = '1900-01-01'
const DATE_MAX = new Date().toISOString().slice(0, 10)

function Field({ label, name, defaultValue, placeholder, required, configKey, type = 'text', maxLength, min, max }: {
  label: string; name: string; defaultValue?: string; placeholder?: string; configKey?: string
  required?: boolean; type?: string; maxLength?: number; min?: string; max?: string
}) {
  const effectiveRequired = useRequired(configKey, required)
  const isBirthDate = name === 'data_nascimento'
  return (
    <div data-field={name}>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}{effectiveRequired ? <span className="text-red-500 ml-0.5">*</span> : <span className="text-gray-400 font-normal ml-1">(opcional)</span>}
      </label>
      <input name={name} type={type} defaultValue={defaultValue} placeholder={placeholder}
        required={effectiveRequired} maxLength={maxLength}
        min={type === 'date' ? (min ?? DATE_MIN) : undefined}
        max={type === 'date' ? (max ?? (isBirthDate ? DATE_MAX : '2100-12-31')) : undefined}
        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50" />
    </div>
  )
}

function TextArea({ label, name, defaultValue, placeholder, required, configKey, rows = 4 }: {
  label: string; name: string; defaultValue?: string; placeholder?: string; required?: boolean; configKey?: string; rows?: number
}) {
  const effectiveRequired = useRequired(configKey, required)
  return (
    <div data-field={name}>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}{effectiveRequired ? <span className="text-red-500 ml-0.5">*</span> : <span className="text-gray-400 font-normal ml-1">(opcional)</span>}
      </label>
      <textarea name={name} defaultValue={defaultValue} placeholder={placeholder} required={effectiveRequired} rows={rows}
        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50 resize-none" />
    </div>
  )
}

function Select({ label, name, defaultValue, required, configKey, options, onChange }: {
  label: string; name: string; defaultValue?: string; required?: boolean; configKey?: string
  options: { value: string; label: string }[]
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void
}) {
  const d = useContext(DictCtx)
  const effectiveRequired = useRequired(configKey, required)
  return (
    <div data-field={name}>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}{effectiveRequired ? <span className="text-red-500 ml-0.5">*</span> : <span className="text-gray-400 font-normal ml-1">(opcional)</span>}
      </label>
      <select name={name} defaultValue={defaultValue ?? ''} required={effectiveRequired} onChange={onChange}
        className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50">
        <option value="" disabled>{d.nav.select_placeholder}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
}

function SectionTitle({ number, title }: { number: string; title: string }) {
  return (
    <div className="mb-6">
      <span className="text-xs font-bold text-indigo-500 uppercase tracking-widest">{number}</span>
      <h2 className="text-xl font-bold text-gray-900 mt-1">{title}</h2>
      <div className="h-0.5 bg-indigo-100 mt-3" />
    </div>
  )
}

function InfoBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-4 text-sm text-indigo-800 leading-relaxed">
      {children}
    </div>
  )
}

// ── Seções ─────────────────────────────────────────────────────────────────

function S1Nome({ prefill, data }: { prefill?: Prefill; data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s1.section} title={d.s1.title} />
      <Field label={d.s1.nome} name="nome" type="text"
        defaultValue={data?.nome ?? prefill?.nome} required />
    </div>
  )
}

function S3Termo({ data, schoolType }: { data?: Record<string, string>; schoolType?: string | null }) {
  const d = useContext(DictCtx)
  const hidden = useContext(HiddenCtx)
  // "Escola" não faz sentido pra quem só vem alguns dias (seminário/evento)
  // — os termos usam {local} pra caber nos dois casos sem duplicar a lista.
  const local = isDirectEnrollmentType(schoolType) ? d.s3.local_base : d.s3.local_escola
  // Termos 4 e 5 mencionam "missão" — não faz sentido pra quem só vem a um
  // evento de alguns dias, então ganham texto próprio nesse caso.
  const overrides: Record<number, string> = schoolType === 'evento'
    ? { 3: d.s3.termo4_evento, 4: d.s3.termo5_evento }
    : {}
  // Filtra antes de numerar, pra não deixar buraco na numeração quando a
  // escola esconde um item específico (ex: pular direto de "8." pra "9.").
  const visibleTerms = d.s3.terms
    .map((term, i) => ({ term: t(overrides[i] ?? term, { local }), key: `termo_${i + 1}` }))
    .filter(({ key }) => !hidden.has(`s3.${key}`))
  return (
    <div className="space-y-5">
      <SectionTitle number={d.s3.section} title={d.s3.title} />
      <div className="space-y-2">
        {visibleTerms.map(({ term, key }, i) => (
          <label key={key} className="flex items-start gap-3 p-3 rounded-xl border border-gray-100 hover:border-indigo-200 cursor-pointer">
            <input type="checkbox" name={key} value="sim"
              defaultChecked={data?.[key] === 'sim'} required
              className="mt-0.5 accent-indigo-600 flex-shrink-0" />
            <span className="text-sm text-gray-700">{i + 1}. {term}</span>
          </label>
        ))}
      </div>
      <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" name="aceite_termos" value="sim"
            defaultChecked={data?.aceite_termos === 'sim'} required
            className="mt-0.5 accent-yellow-600 flex-shrink-0" />
          <span className="text-sm font-semibold text-yellow-800">
            {d.s3.aceite}
          </span>
        </label>
      </div>
    </div>
  )
}

const CATEGORIAS: CategoriaHospedagem[] = ['masculina', 'feminina', 'casal']

function categoriaLabel(d: FormDict, cat: string | undefined): string {
  return cat === 'masculina' ? d.s4.cat_masculina : cat === 'feminina' ? d.s4.cat_feminina : cat === 'casal' ? d.s4.cat_casal : ''
}

function S4Escola({ schoolName, className, data, orgName, schoolType, lodgingCategories }: { schoolName: string; className?: string; data?: Record<string, string>; orgName: string; schoolType?: string | null; lodgingCategories?: Record<CategoriaHospedagem, boolean> | null }) {
  const d = useContext(DictCtx)
  const isEvento = schoolType === 'evento'
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s4.section} title={isEvento ? d.s4.title_evento : d.s4.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label={isEvento ? d.s4.escola_evento : d.s4.escola} name="escola" defaultValue={data?.escola ?? schoolName} required />
        <Field label={d.s4.turma} name="turma" defaultValue={data?.turma ?? className ?? ''} />
        <H id="s4.como_conheceu"><div className="sm:col-span-2">
          <Select label={isEvento ? d.s4.como_conheceu_evento : d.s4.como_conheceu} name="como_conheceu" required configKey="s4.como_conheceu"
            defaultValue={data?.como_conheceu}
            options={[
              { value: 'indicacao', label: d.s4.how_know_indicacao },
              { value: 'redes_sociais', label: d.s4.how_know_redes },
              { value: 'site', label: d.s4.how_know_site },
              { value: 'evento', label: d.s4.how_know_evento },
              { value: 'church', label: d.s4.how_know_church },
              { value: 'outro', label: d.s4.how_know_outro },
            ]} />
        </div></H>
        <H id="s4.como_conheceu_jocum"><div className="sm:col-span-2">
          <Field label={t(d.s4.como_conheceu_jocum, { orgName: orgShortName(orgName) })} name="como_conheceu_jocum" configKey="s4.como_conheceu_jocum" defaultValue={data?.como_conheceu_jocum} />
        </div></H>
        <H id="s4.conversou_equipe"><Select label={d.s4.conversou_equipe}
          name="conversou_equipe" required configKey="s4.conversou_equipe" defaultValue={data?.conversou_equipe}
          options={[
            { value: 'sim', label: d.s4.conversou_sim },
            { value: 'nao', label: d.s4.conversou_nao },
          ]} /></H>
        <H id="s4.conversou_com_quem"><Field label={d.s4.conversou_com_quem} name="conversou_com_quem" configKey="s4.conversou_com_quem"
          defaultValue={data?.conversou_com_quem} /></H>
        <H id="s4.motivacao"><div className="sm:col-span-2">
          <TextArea label={d.s4.motivacao} name="motivacao" configKey="s4.motivacao"
            defaultValue={data?.motivacao} required rows={4} />
        </div></H>
        {lodgingCategories && (
          <div className="sm:col-span-2" data-field="categoria_hospedagem">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {d.s4.categoria_hospedagem}<span className="text-red-500 ml-0.5">*</span>
            </label>
            <select name="categoria_hospedagem" defaultValue={data?.categoria_hospedagem ?? ''} required
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50">
              <option value="" disabled>{d.nav.select_placeholder}</option>
              {CATEGORIAS.map(cat => (
                // A já escolhida antes continua selecionável mesmo esgotada
                // — o envio é que barra, com a mensagem explicando.
                <option key={cat} value={cat} disabled={lodgingCategories[cat] && data?.categoria_hospedagem !== cat}>
                  {categoriaLabel(d, cat)}{lodgingCategories[cat] ? ` (${d.s4.cat_esgotada})` : ''}
                </option>
              ))}
            </select>
            <p className="text-xs text-gray-400 mt-1">{d.s4.cat_hint}</p>
            {CATEGORIAS.every(cat => lodgingCategories[cat]) && !data?.categoria_hospedagem && (
              <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{d.s4.cat_all_full}</p>
            )}
          </div>
        )}
        <H id="s4.data_chegada">
          <Field label={d.s4.data_chegada} name="data_chegada" type="date" configKey="s4.data_chegada" defaultValue={data?.data_chegada} required />
        </H>
        <H id="s4.horario_chegada">
          <Field label={d.s4.horario_chegada} name="horario_chegada" type="time" configKey="s4.horario_chegada" defaultValue={data?.horario_chegada} required />
        </H>
        <H id="s4.data_chegada">
          <p className="sm:col-span-2 text-xs text-gray-400 -mt-2">{d.s4.data_chegada_hint}</p>
        </H>
        <H id="s4.data_saida">
          <Field label={d.s4.data_saida} name="data_saida" type="date" configKey="s4.data_saida" defaultValue={data?.data_saida} />
        </H>
        <H id="s4.horario_saida">
          <Field label={d.s4.horario_saida} name="horario_saida" type="time" configKey="s4.horario_saida" defaultValue={data?.horario_saida} />
        </H>
        <H id="s4.base_origem">
          <Field label={d.s4.base_origem} name="base_origem" configKey="s4.base_origem" defaultValue={data?.base_origem} />
        </H>
        <H id="s4.meio_transporte">
          <Field label={d.s4.meio_transporte} name="meio_transporte" configKey="s4.meio_transporte" defaultValue={data?.meio_transporte} />
        </H>
        <H id="s4.necessidades_acomodacao"><div className="sm:col-span-2">
          <TextArea label={d.s4.necessidades_acomodacao} name="necessidades_acomodacao" configKey="s4.necessidades_acomodacao"
            defaultValue={data?.necessidades_acomodacao} rows={2} />
        </div></H>
      </div>
    </div>
  )
}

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
    } catch { /* sem auto-fill, usuário preenche manualmente */ }
    setLoadingCep(false)
  }

  return (
    <>
      <div className="sm:col-span-2 mt-2"><p className="text-sm font-semibold text-gray-700 border-t pt-3">{d.s5.endereco_section}</p></div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{d.s5.cep}</label>
        <input name="cep" value={cep} onChange={e => setCepRaw(e.target.value)} onBlur={handleCepBlur}
          placeholder="00000-000" maxLength={9} inputMode="numeric"
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50" />
        {loadingCep && <p className="text-xs text-indigo-500 mt-1">{d.nav.loading_cep}</p>}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{d.s5.bairro}</label>
        <input name="bairro" value={bairro} onChange={e => setBairro(e.target.value)}
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50" />
      </div>
      <div className="sm:col-span-2">
        <label className="block text-sm font-medium text-gray-700 mb-1">{d.s5.endereco_rua}</label>
        <input name="endereco" value={endereco} onChange={e => setEndereco(e.target.value)}
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50" />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{d.s5.cidade} <span className="text-red-500">*</span></label>
        <input name="cidade" value={cidade} onChange={e => setCidade(e.target.value)} required
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50" />
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{d.s5.estado} <span className="text-red-500">*</span></label>
        <input name="estado" value={estado} onChange={e => setEstado(e.target.value)} required
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50" />
      </div>
    </>
  )
}

function ZipAddressFields({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  return (
    <>
      <div className="sm:col-span-2 mt-2"><p className="text-sm font-semibold text-gray-700 border-t pt-3">{d.s5.endereco_section}</p></div>
      <Field label={d.s5.cep} name="cep" defaultValue={data?.cep} placeholder={d.s5.zip_placeholder} />
      <Field label={d.s5.bairro} name="bairro" defaultValue={data?.bairro} />
      <div className="sm:col-span-2">
        <Field label={d.s5.endereco_rua} name="endereco" defaultValue={data?.endereco} />
      </div>
      <Field label={d.s5.cidade} name="cidade" defaultValue={data?.cidade} required />
      <Field label={d.s5.estado} name="estado" defaultValue={data?.estado} required />
    </>
  )
}

function S5Dados({ prefill, data, onNationalityChange, categoriaHospedagem }: {
  prefill?: Prefill
  data?: Record<string, string>
  onNationalityChange?: (isBrazilian: boolean) => void
  categoriaHospedagem?: string
}) {
  const d = useContext(DictCtx)
  const hidden = useContext(HiddenCtx)
  const reqOverrides = useContext(RequiredCtx)
  const [estrangeiro, setEstrangeiro] = useState(data?.is_brasileiro === 'nao')
  const [estudando, setEstudando] = useState(data?.estudando === 'sim')
  const [casado, setCasado] = useState(data?.estado_civil === 'casado')
  const [conjugeParticipa, setConjugeParticipa] = useState(data?.conjuge_participa_evento === 'sim')
  const hospedagemCasal = casado && categoriaHospedagem === 'casal'

  function handleNationality(e: React.ChangeEvent<HTMLSelectElement>) {
    const isForeigner = e.target.value === 'nao'
    setEstrangeiro(isForeigner)
    onNationalityChange?.(!isForeigner)
  }

  // Se a escola escondeu os documentos que apareceriam nesse ramo (RG/CPF/
  // Passaporte pra brasileiro, só Passaporte pra estrangeiro), não sobra
  // nada pra pedir — some com a seção inteira em vez de mostrar o título e
  // o aviso "preencha ao menos um" sem nenhum campo embaixo.
  const showDocumentos = estrangeiro
    ? !hidden.has('s5.passaporte')
    : !hidden.has('s5.rg') || !hidden.has('s5.cnh') || !hidden.has('s5.cpf') || !hidden.has('s5.passaporte')

  return (
    <div className="space-y-4">
      <SectionTitle number={d.s5.section} title={d.s5.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label={d.s5.email} name="email" type="email"
          defaultValue={data?.email ?? prefill?.email} required />
        <InternationalPhoneField phoneName="celular" countryName="celular_country"
          label={d.s5.celular} defaultCountryIso="BR" defaultPhone={data?.celular ?? prefill?.telefone} />
        <Select label={d.s5.sexo} name="sexo" required defaultValue={data?.sexo} options={[
          { value: 'M', label: d.opts.gender_m },
          { value: 'F', label: d.opts.gender_f },
        ]} />
        <Field label={d.s5.data_nascimento} name="data_nascimento" type="date"
          defaultValue={data?.data_nascimento} required />
        <H id="s5.estado_civil">
          <Select label={d.s5.estado_civil} name="estado_civil" required configKey="s5.estado_civil" defaultValue={data?.estado_civil}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setCasado(e.target.value === 'casado')}
            options={[
              { value: 'solteiro', label: d.s5.solteiro },
              { value: 'casado', label: d.s5.casado },
              { value: 'comprometido', label: d.s5.comprometido },
              { value: 'divorciado', label: d.s5.divorciado },
              { value: 'viuvo', label: d.s5.viuvo },
            ]} />
        </H>
        {/* Hospedagem de casal = uma inscrição pelos dois: o nome do cônjuge
            é obrigatório (acima da config da escola) e a pessoa diz se o
            cônjuge também participa do evento ou só vem se hospedar junto —
            só no primeiro caso ele vira participante na aprovação (ver
            enrollLodgingSpouse). A hospedagem (2 vagas, valor de casal) é a
            mesma nos dois casos. */}
        {hospedagemCasal ? (<>
          <Field label={d.s5.conjuge_nome} name="conjuge_nome" required defaultValue={data?.conjuge_nome} />
          <div className="sm:col-span-2 space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
            <Select label={d.s5.conjuge_participa_evento} name="conjuge_participa_evento" required
              defaultValue={data?.conjuge_participa_evento}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setConjugeParticipa(e.target.value === 'sim')}
              options={[
                { value: 'sim', label: d.s5.conjuge_participa_sim },
                { value: 'nao', label: d.s5.conjuge_participa_nao },
              ]} />
            <p className="text-xs text-gray-500">{d.s5.conjuge_participa_hint}</p>
            {conjugeParticipa && (
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label={d.s5.conjuge_data_nascimento} name="conjuge_data_nascimento" type="date" max={DATE_MAX}
                  required defaultValue={data?.conjuge_data_nascimento} />
                <Field label={d.s5.conjuge_email} name="conjuge_email" type="email" defaultValue={data?.conjuge_email} />
                <InternationalPhoneField phoneName="conjuge_celular" countryName="conjuge_celular_country"
                  label={d.s5.conjuge_celular} defaultCountryIso="BR" defaultPhone={data?.conjuge_celular} />
              </div>
            )}
          </div>
        </>) : (
          <H id="s5.conjuge_nome">
            {casado && <Field label={d.s5.conjuge_nome} name="conjuge_nome" configKey="s5.conjuge_nome" defaultValue={data?.conjuge_nome} />}
          </H>
        )}
        <Select label={d.s5.is_brasileiro} name="is_brasileiro" required
          defaultValue={data?.is_brasileiro}
          options={[
            { value: 'sim', label: d.s5.is_brasileiro_sim },
            { value: 'nao', label: d.s5.is_brasileiro_nao },
          ]} onChange={handleNationality} />
        {estrangeiro && <>
          <Field label={d.s5.nacionalidade} name="nacionalidade"
            defaultValue={data?.nacionalidade} required />
          <Select label={d.s5.fluencia_portugues} name="fluencia_portugues"
            defaultValue={data?.fluencia_portugues}
            options={[
              { value: 'basico', label: d.opts.basic },
              { value: 'intermediario', label: d.opts.intermediate },
              { value: 'avancado', label: d.opts.advanced },
              { value: 'fluente', label: d.opts.fluent },
            ]} />
          <Select label={d.s5.idioma_preferencia} name="idioma_preferencia_comunicacao"
            defaultValue={data?.idioma_preferencia_comunicacao}
            options={[
              { value: 'portugues', label: d.s5.idioma_portugues },
              { value: 'ingles', label: d.s5.idioma_ingles },
              { value: 'espanhol', label: d.s5.idioma_espanhol },
              { value: 'outro', label: d.s5.idioma_preferencia_outro },
            ]} />
        </>}

        {/* Formação */}
        <div className="sm:col-span-2 mt-2"><p className="text-sm font-semibold text-gray-700 border-t pt-3">{d.s5.formacao_section}</p></div>
        <Field label={d.s5.formacao} name="formacao" defaultValue={data?.formacao} />
        <H id="s5.estudando">
          <Select label={d.s5.estudando} name="estudando" required configKey="s5.estudando"
            defaultValue={data?.estudando}
            options={[
              { value: 'sim', label: d.opts.yes },
              { value: 'nao', label: d.opts.no },
            ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEstudando(e.target.value === 'sim')} />
          {estudando && (
            <div className="sm:col-span-2">
              <Field label={d.s5.curso_atual} name="curso_atual" defaultValue={data?.curso_atual} />
            </div>
          )}
        </H>
        <Field label={d.s5.profissao} name="profissao" defaultValue={data?.profissao} />
        <H id="s5.trabalha">
          <Select label={d.s5.trabalha} name="trabalha" required configKey="s5.trabalha" defaultValue={data?.trabalha} options={[
            { value: 'sim', label: d.opts.yes },
            { value: 'nao', label: d.opts.no },
          ]} />
        </H>
        <H id="s5.experiencias"><div className="sm:col-span-2">
          <TextArea label={d.s5.experiencias} name="experiencias" configKey="s5.experiencias"
            defaultValue={data?.experiencias} rows={3} />
        </div></H>
        <H id="s5.habilidades"><div className="sm:col-span-2">
          <TextArea label={d.s5.habilidades} name="habilidades" configKey="s5.habilidades" defaultValue={data?.habilidades} rows={3} />
        </div></H>

        {/* Idiomas — field names are fixed (DB keys), only labels are translated */}
        <div className="sm:col-span-2 mt-2"><p className="text-sm font-semibold text-gray-700 border-t pt-3">{d.s5.idiomas_section}</p></div>
        {([
          { label: d.s5.idioma_portugues, name: 'idioma_português', defaultNativo: true },
          { label: d.s5.idioma_ingles,    name: 'idioma_inglês',    defaultNativo: false },
          { label: d.s5.idioma_espanhol,  name: 'idioma_espanhol',  defaultNativo: false },
        ] as { label: string; name: string; defaultNativo: boolean }[]).map(({ label, name, defaultNativo }) => (
          <div key={name}>
            <Select label={label} name={name}
              defaultValue={data?.[name] ?? (defaultNativo ? 'nativo' : '')}
              options={[
                { value: 'nativo',        label: d.opts.native },
                { value: 'basico',        label: d.opts.basic },
                { value: 'intermediario', label: d.opts.intermediate },
                { value: 'avancado',      label: d.opts.advanced },
                { value: 'fluente',       label: d.opts.fluent },
                { value: 'nao_falo',      label: d.opts.dont_speak },
              ]} />
          </div>
        ))}
        <Field label={d.s5.outro_idioma} name="outro_idioma"
          defaultValue={data?.outro_idioma} placeholder={d.s5.outro_idioma_placeholder} />

        {/* Documentos */}
        {showDocumentos && (<>
          <div className="sm:col-span-2 mt-2">
            <p className="text-sm font-semibold text-gray-700 border-t pt-3">{d.s5.documentos_section}</p>
            {!estrangeiro && <p className="text-xs text-gray-400 mt-1">{d.s5.documentos_hint}</p>}
          </div>
          {!estrangeiro ? (<>
            {/* RG sem máscara — alguns estados emitem números fora do padrão
                00.000.000-0 (mais dígitos, sem dígito verificador etc.) e a
                máscara truncava/rejeitava esses casos. */}
            <H id="s5.rg"><Field label={d.s5.rg} name="rg" configKey="s5.rg" defaultValue={data?.rg} maxLength={20} /></H>
            <H id="s5.cnh"><Field label={d.s5.cnh} name="cnh" defaultValue={data?.cnh} maxLength={20} /></H>
            <H id="s5.cpf"><MaskedInput mask="cpf" name="cpf" label={d.s5.cpf} defaultValue={data?.cpf}
              required={reqOverrides['s5.cpf']} /></H>
            <H id="s5.passaporte"><Field label={d.s5.passaporte_opcional} name="passaporte" configKey="s5.passaporte" defaultValue={data?.passaporte} maxLength={20} /></H>
          </>) : (<>
            <H id="s5.passaporte"><div className="sm:col-span-2">
              <Field label={d.s5.passaporte_required} name="passaporte" configKey="s5.passaporte" defaultValue={data?.passaporte}
                required maxLength={20} placeholder="Ex: AB123456" />
            </div></H>
          </>)}
        </>)}
        <H id="s5.servico_militar">
          <Select label={d.s5.servico_militar} name="servico_militar" configKey="s5.servico_militar"
            defaultValue={data?.servico_militar}
            options={[
              { value: 'sim', label: d.s5.sm_sim },
              { value: 'nao', label: d.s5.sm_nao },
              { value: 'nao_aplicavel', label: d.s5.sm_na },
            ]} />
        </H>

        {/* Endereço */}
        <H id="s5.endereco_bloco"><>
          {!estrangeiro
            ? <CepAddressFields data={data} />
            : <ZipAddressFields data={data} />
          }
          <Field label={d.s5.pais} name="pais" defaultValue={data?.pais ?? (estrangeiro ? '' : 'Brasil')} required />
        </></H>

        {/* Redes sociais */}
        <H id="s5.redes_bloco"><>
          <div className="sm:col-span-2 mt-2"><p className="text-sm font-semibold text-gray-700 border-t pt-3">{d.s5.redes_section}</p></div>
          <Field label="Instagram" name="instagram" defaultValue={data?.instagram} placeholder="@usuario" />
          <Field label="Facebook" name="facebook" defaultValue={data?.facebook} />
          <Field label="TikTok" name="tiktok" defaultValue={data?.tiktok} />
          <Field label="LinkedIn" name="linkedin" defaultValue={data?.linkedin} />
          <div className="sm:col-span-2">
            <Field label={d.s5.outros_links} name="outros_links" defaultValue={data?.outros_links} />
          </div>
        </></H>

        {/* Emergência */}
        <div className="sm:col-span-2 mt-2"><p className="text-sm font-semibold text-gray-700 border-t pt-3">{d.s5.emergencia_section}</p></div>
        <p className="sm:col-span-2 text-xs text-gray-500">{d.s5.emergencia_hint}</p>
        <Field label={d.s5.emergencia_nome} name="emergencia_nome" defaultValue={data?.emergencia_nome} required />
        <Field label={d.s5.emergencia_parentesco} name="emergencia_parentesco" defaultValue={data?.emergencia_parentesco} required />
        <InternationalPhoneField phoneName="emergencia_telefone" countryName="emergencia_telefone_country"
          label={d.s5.emergencia_telefone} defaultCountryIso="BR"
          defaultPhone={data?.emergencia_telefone} required />
        <Field label={d.s5.emergencia_email} name="emergencia_email" type="email" defaultValue={data?.emergencia_email} />
        <Field label={d.s5.emergencia_cidade} name="emergencia_cidade" defaultValue={data?.emergencia_cidade} />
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

function idadeCrianca(dateStr: string, d: FormDict): string | null {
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
  if (years >= 5) return t(d.s7.filhos_idade_anos, { anos: String(years) })
  if (years === 0) return t(d.s7.filhos_idade_meses, { meses: String(months) })
  if (months === 0) return t(d.s7.filhos_idade_anos, { anos: String(years) })
  return t(d.s7.filhos_idade_anos_meses, { anos: String(years), meses: String(months) })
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
  const inputClass = "w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50"

  return (
    <div className="sm:col-span-2 space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-sm font-medium text-gray-700">{d.s7.filhos_dados}</label>
        <span className="text-xs font-medium text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
          {t(d.s7.filhos_contagem, { count: String(filled.length) })}
        </span>
      </div>
      {rows.map((row, i) => (
        <div key={i} className="relative rounded-xl border border-gray-200 bg-white p-3 space-y-2">
          {rows.length > 1 && (
            <button type="button" onClick={() => removeRow(i)} aria-label={d.s7.filhos_remove}
              className="absolute top-2 right-2 text-gray-400 hover:text-red-500 text-sm">✕</button>
          )}
          <input type="text" value={row.nome} onChange={e => updateRow(i, { nome: e.target.value })}
            placeholder={d.s7.filhos_nome_ph} required className={`${inputClass} pr-8`} />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">{d.s7.filhos_sexo}</label>
              <select value={row.sexo} onChange={e => updateRow(i, { sexo: e.target.value })} className={inputClass}>
                <option value="" disabled>{d.nav.select_placeholder}</option>
                <option value="M">{d.opts.gender_m}</option>
                <option value="F">{d.opts.gender_f}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-0.5">{d.s7.filhos_nascimento}</label>
              <input type="date" value={row.data_nascimento} max={new Date().toISOString().slice(0, 10)}
                onChange={e => updateRow(i, { data_nascimento: e.target.value })} className={inputClass} />
              {row.data_nascimento && (
                <p className="text-xs text-indigo-700 mt-1">{idadeCrianca(row.data_nascimento, d)}</p>
              )}
            </div>
          </div>
        </div>
      ))}
      <button type="button" onClick={addRow}
        className="text-xs font-semibold text-indigo-600 hover:text-indigo-800">
        {d.s7.filhos_add}
      </button>
      <input type="hidden" name="filhos_dados" value={serialized} readOnly />
    </div>
  )
}

function S6Historia({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s6.section} title={d.s6.title} />
      <div className="grid grid-cols-1 gap-4">
        <TextArea label={d.s6.sobre_voce} name="sobre_voce" configKey="s6.sobre_voce" defaultValue={data?.sobre_voce} required rows={5} />
        <TextArea label={d.s6.processo_decisao} name="processo_decisao" configKey="s6.processo_decisao"
          defaultValue={data?.processo_decisao} required rows={4} />
        <TextArea label={d.s6.expectativas} name="expectativas" configKey="s6.expectativas"
          defaultValue={data?.expectativas} required rows={4} />
        <TextArea label={d.s6.motivacoes} name="motivacoes" configKey="s6.motivacoes"
          defaultValue={data?.motivacoes} required rows={3} />
        <TextArea label={d.s6.responsabilidades} configKey="s6.responsabilidades"
          name="responsabilidades" defaultValue={data?.responsabilidades} rows={3} />
      </div>
    </div>
  )
}

function S7Familia({ data, estadoCivilS5, hideConjugeParticipa }: { data?: Record<string, string>; estadoCivilS5?: string; hideConjugeParticipa?: boolean }) {
  const d = useContext(DictCtx)
  const hidden = useContext(HiddenCtx)
  const initialCivil = data?.estado_civil_atual ?? estadoCivilS5 ?? ''
  const estadoCivil = initialCivil
  const [temFilhos, setTemFilhos] = useState(data?.tem_filhos === 'sim')
  const [filhosVirao, setFilhosVirao] = useState(data?.filhos_virao ?? '')
  const [dataCasamento, setDataCasamento] = useState(data?.data_casamento ?? '')
  const anosCasados = anosDesde(dataCasamento)

  const civilMap: Record<string, string> = {
    solteiro: d.s5.solteiro,
    casado: d.s5.casado,
    comprometido: d.s5.comprometido,
    divorciado: d.s5.divorciado,
    viuvo: d.s5.viuvo,
  }

  return (
    <div className="space-y-4">
      <SectionTitle number={d.s7.section} title={d.s7.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <H id="s7.nome_pai"><Field label={d.s7.nome_pai} name="nome_pai" configKey="s7.nome_pai" defaultValue={data?.nome_pai} /></H>
        <H id="s7.nome_mae"><Field label={d.s7.nome_mae} name="nome_mae" configKey="s7.nome_mae" defaultValue={data?.nome_mae} /></H>
        <H id="s7.pais_cristaos"><Select label={d.s7.pais_cristaos} name="pais_cristaos" configKey="s7.pais_cristaos" defaultValue={data?.pais_cristaos} options={[
          { value: 'ambos', label: d.s7.pc_ambos },
          { value: 'apenas_um', label: d.s7.pc_apenas_um },
          { value: 'nenhum', label: d.s7.pc_nenhum },
        ]} /></H>
        <H id="s7.familia_apoia"><Select label={d.s7.familia_apoia} name="familia_apoia" required configKey="s7.familia_apoia"
          defaultValue={data?.familia_apoia} options={[
            { value: 'sim', label: d.opts.yes },
            { value: 'parcialmente', label: d.opts.partially },
            { value: 'nao', label: d.opts.no },
          ]} /></H>
        <div className="sm:col-span-2">
          <TextArea label={d.s7.situacao_familiar} configKey="s7.situacao_familiar"
            name="situacao_familiar" defaultValue={data?.situacao_familiar} rows={3} />
        </div>

        <input type="hidden" name="estado_civil_atual" value={estadoCivil || initialCivil} />
        {(estadoCivil || initialCivil) && (
          <div className="sm:col-span-2 bg-gray-50 border border-gray-200 rounded-xl px-4 py-2 text-sm text-gray-600">
            {d.s5.civil_label} <strong>
              {civilMap[estadoCivil || initialCivil] ?? (estadoCivil || initialCivil)}
            </strong>
            <span className="text-xs text-gray-400 ml-2">{d.s5.civil_from_s5}</span>
          </div>
        )}

        {(estadoCivil === 'casado' || initialCivil === 'casado') && <>
          <H id="s7.conjuge_nome_idade"><Field label={d.s7.conjuge_nome_idade} name="conjuge_nome_idade" configKey="s7.conjuge_nome_idade" defaultValue={data?.conjuge_nome_idade} /></H>
          <H id="s7.data_casamento"><div data-field="data_casamento">
            <label className="block text-sm font-medium text-gray-700 mb-1">{d.s7.data_casamento}</label>
            <input type="date" name="data_casamento" value={dataCasamento} max={new Date().toISOString().slice(0, 10)}
              onChange={e => setDataCasamento(e.target.value)}
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50" />
            {anosCasados !== null && (
              <p className="text-xs text-indigo-700 mt-1">{t(d.s7.data_casamento_anos, { anos: String(anosCasados) })}</p>
            )}
          </div></H>
          <H id="s7.conjuge_apoia"><Select label={d.s7.conjuge_apoia} name="conjuge_apoia" configKey="s7.conjuge_apoia" defaultValue={data?.conjuge_apoia} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} /></H>
          {/* Hospedagem de casal já perguntou isso na seção 5 (conjuge_participa_evento). */}
          {!hideConjugeParticipa && <H id="s7.conjuge_participa"><Select label={d.s7.conjuge_participa} name="conjuge_participa" configKey="s7.conjuge_participa" defaultValue={data?.conjuge_participa} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} /></H>}
        </>}

        {(estadoCivil === 'comprometido' || initialCivil === 'comprometido') && <>
          <H id="s7.tempo_compromisso"><Field label={d.s7.tempo_compromisso} name="tempo_compromisso" configKey="s7.tempo_compromisso" defaultValue={data?.tempo_compromisso} /></H>
          <H id="s7.compromisso_apoia"><Select label={d.s7.compromisso_apoia} name="compromisso_apoia" configKey="s7.compromisso_apoia" defaultValue={data?.compromisso_apoia} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} /></H>
          <H id="s7.situacao_relacional"><div className="sm:col-span-2">
            <TextArea label={d.s7.situacao_relacional} name="situacao_relacional" configKey="s7.situacao_relacional"
              defaultValue={data?.situacao_relacional} rows={2} />
          </div></H>
        </>}

        <div className="sm:col-span-2 mt-2">
          <Select label={d.s7.tem_filhos} name="tem_filhos" configKey="s7.tem_filhos" defaultValue={data?.tem_filhos} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
            setTemFilhos(e.target.value === 'sim')
            setFilhosVirao('')
          }} />
        </div>
        {temFilhos && <>
          <H id="s7.filhos_virao">
            <Select label={d.s7.filhos_virao} name="filhos_virao" configKey="s7.filhos_virao" defaultValue={data?.filhos_virao} options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
            ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setFilhosVirao(e.target.value)} />
          </H>
          {/* Dados dos filhos e com quem ficam só fazem sentido se os filhos
              vierem junto (cuidado deles durante o programa) — perguntar só
              nesse caso, a menos que a escola tenha escondido a pergunta
              "filhos virão?" (aí não tem como condicionar, pede direto). */}
          {(hidden.has('s7.filhos_virao') || filhosVirao === 'sim' || (!filhosVirao && data?.filhos_virao === 'sim')) && <>
            <H id="s7.filhos_dados"><ChildrenField data={data?.filhos_dados} /></H>
            <H id="s7.filhos_ficam_com">
              <Field label={d.s7.filhos_ficam_com} name="filhos_ficam_com" configKey="s7.filhos_ficam_com"
                defaultValue={data?.filhos_ficam_com} />
            </H>
          </>}
        </>}
      </div>
    </div>
  )
}

// Quem responde a recomendação: aparece na seção 8 e de novo na 10, onde a
// pessoa já está pensando na escola/projeto e pode mudar sem voltar.
function ReferenceChoice({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const d = useContext(DictCtx)
  return (
    <fieldset data-field="referencia_por">
      <legend className="block text-sm font-medium text-gray-700 mb-1">
        {d.s8.referencia_por}<span className="text-red-500 ml-0.5">*</span>
      </legend>
      <div className="grid sm:grid-cols-2 gap-2">
        {[{ v: 'pastor', label: d.s8.referencia_pastor }, { v: 'lider', label: d.s8.referencia_lider }].map(o => (
          <label key={o.v} className={`flex min-h-11 items-center gap-3 rounded-xl border px-4 py-2.5 text-sm cursor-pointer transition-colors ${value === o.v ? 'border-indigo-400 bg-indigo-50 font-semibold text-gray-900' : 'border-gray-200 bg-gray-50 text-gray-700 hover:border-indigo-300'}`}>
            <input type="radio" name="referencia_por" value={o.v} required checked={value === o.v} onChange={() => onChange(o.v)}
              className="size-4 flex-shrink-0 accent-indigo-600" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

const hasPhone = (v: string | undefined) => (v ?? '').replace(/\D/g, '').length > 4

// Inscrição começada antes desta pergunta: quem já deu o contato do pastor fica com ele.
function initialReference(church?: Record<string, string>) {
  return church?.referencia_por || (church?.pastor_email?.trim() || hasPhone(church?.pastor_telefone) ? 'pastor' : '')
}

function S8Igreja({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  const askReference = canChooseLeader(useContext(HiddenCtx))
  const [referenciaPor, setReferenciaPor] = useState(() => initialReference(data))
  const leaderAnswers = askReference && referenciaPor === 'lider'
  const [participa, setParticipa] = useState(data?.tem_ministerio === 'sim')
  const [lideranca, setLideranca] = useState(data?.tem_lideranca === 'sim')
  const [conversou, setConversou] = useState(data?.conversou_pastor === 'sim')
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s8.section} title={d.s8.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Field label={d.s8.igreja_nome} name="igreja_nome" defaultValue={data?.igreja_nome} required />
        </div>
        <Field label={d.s8.igreja_cidade} name="igreja_cidade" defaultValue={data?.igreja_cidade} required />
        <Field label={d.s8.tempo_igreja} name="tempo_igreja" defaultValue={data?.tempo_igreja} required />
        <Select label={d.s8.membro_oficial} name="membro_oficial" defaultValue={data?.membro_oficial} options={[
          { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
        ]} />
        <Select label={d.s8.tem_ministerio} name="tem_ministerio" configKey="s8.tem_ministerio" defaultValue={data?.tem_ministerio} options={[
          { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
        ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setParticipa(e.target.value === 'sim')} />
        {participa && <>
          <Field label={d.s8.ministerio_qual} name="ministerio_qual" configKey="s8.ministerio_qual" defaultValue={data?.ministerio_qual} />
          <Field label={d.s8.ministerio_tempo} name="ministerio_tempo" configKey="s8.ministerio_tempo" defaultValue={data?.ministerio_tempo} />
          <Select label={d.s8.tem_lideranca} name="tem_lideranca" configKey="s8.tem_lideranca" defaultValue={data?.tem_lideranca} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setLideranca(e.target.value === 'sim')} />
          {lideranca && <Field label={d.s8.lideranca_cargo} name="lideranca_cargo" configKey="s8.lideranca_cargo" defaultValue={data?.lideranca_cargo} />}
          <div className="sm:col-span-2">
            <TextArea label={d.s8.responsabilidades_igreja} name="responsabilidades_igreja" configKey="s8.responsabilidades_igreja"
              defaultValue={data?.responsabilidades_igreja} rows={3} />
          </div>
        </>}

        <H id="s8.pastor_bloco"><div className="sm:col-span-2 mt-2 border-t pt-3">
          <p className="text-sm font-semibold text-gray-700 mb-3">{d.s8.pastor_section}</p>
        </div></H>
        <H id="s8.pastor_bloco"><Select label={d.s8.conversou_pastor} name="conversou_pastor" required
          defaultValue={data?.conversou_pastor}
          options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setConversou(e.target.value === 'sim')} /></H>
        {conversou && (
          <H id="s8.pastor_bloco"><Select label={d.s8.pastor_concorda} name="pastor_concorda"
            defaultValue={data?.pastor_concorda}
            options={[
              { value: 'sim', label: d.s8.pastor_pc_sim },
              { value: 'parcialmente', label: d.s8.pastor_pc_parcialmente },
              { value: 'nao', label: d.s8.pastor_pc_nao },
            ]} /></H>
        )}
        <H id="s8.pastor_bloco"><Field label={d.s8.pastor_nome} name="pastor_nome" defaultValue={data?.pastor_nome} required /></H>
        <H id="s8.pastor_bloco"><Field label={d.s8.pastor_cargo} name="pastor_cargo" defaultValue={data?.pastor_cargo} /></H>
        <H id="s8.pastor_bloco"><Field label={d.s8.pastor_email} name="pastor_email" type="email" defaultValue={data?.pastor_email} /></H>
        <H id="s8.pastor_bloco"><InternationalPhoneField phoneName="pastor_telefone" countryName="pastor_telefone_country"
          label={d.s8.pastor_telefone} defaultCountryIso="BR"
          defaultPhone={data?.pastor_telefone} /></H>
        {!leaderAnswers && <H id="s8.pastor_bloco"><div className="sm:col-span-2">
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
            {d.s8.pastor_hint}
          </p>
        </div></H>}
        {askReference && (
          <div className="sm:col-span-2 border-t pt-4 mt-2 space-y-2">
            <ReferenceChoice value={referenciaPor} onChange={setReferenciaPor} />
            {leaderAnswers && <p className="text-xs text-gray-600">{d.s8.referencia_lider_hint}</p>}
          </div>
        )}
        {!leaderAnswers && <H id="s8.pastor_bloco"><div className="sm:col-span-2">
          <InfoBox>{d.s8.pastor_infobox}</InfoBox>
        </div></H>}
      </div>
    </div>
  )
}

function S9Referencia({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  const phoneRequired = useRequired('s9.ref_telefone', true)
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s9.section} title={d.s9.title} />
      <InfoBox>{d.s9.infobox}</InfoBox>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Field label={d.s9.ref_nome} name="ref_nome" configKey="s9.ref_nome" defaultValue={data?.ref_nome} required />
        </div>
        <Field label={d.s9.ref_relacionamento} name="ref_relacionamento" configKey="s9.ref_relacionamento"
          defaultValue={data?.ref_relacionamento} required />
        <Field label={d.s9.ref_tempo} name="ref_tempo" configKey="s9.ref_tempo" defaultValue={data?.ref_tempo} required />
        <Select label={d.s9.ref_crista} name="ref_crista" configKey="s9.ref_crista" defaultValue={data?.ref_crista} options={[
          { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
        ]} />
        <Field label={d.s9.ref_email} name="ref_email" type="email" configKey="s9.ref_email" defaultValue={data?.ref_email} required />
        <H id="s9.ref_telefone"><InternationalPhoneField phoneName="ref_telefone" countryName="ref_telefone_country"
          label={d.s9.ref_telefone} defaultCountryIso="BR"
          defaultPhone={data?.ref_telefone} required={phoneRequired} /></H>
      </div>
    </div>
  )
}

type HistoricoOrgEntry = {
  qual: string; org: string; duracao: string; quando: string
  lider_nome: string; lider_email: string; lider_tel: string
  /** O líder desta experiência responde a recomendação. */
  recomenda?: boolean
}

const HISTORICO_ORG_VAZIO: HistoricoOrgEntry = {
  qual: '', org: '', duracao: '', quando: '', lider_nome: '', lider_email: '', lider_tel: '',
}

function parseHistoricoOrg(data?: Record<string, string>): HistoricoOrgEntry[] {
  const raw = data?.hist_lista
  if (raw) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length) {
        return parsed.map((r: unknown) => {
          const row = (r ?? {}) as Partial<HistoricoOrgEntry>
          return {
            qual: row.qual ?? '', org: row.org ?? '', duracao: row.duracao ?? '', quando: row.quando ?? '',
            lider_nome: row.lider_nome ?? '', lider_email: row.lider_email ?? '', lider_tel: row.lider_tel ?? '',
            recomenda: row.recomenda === true,
          }
        })
      }
    } catch { /* segue pro fallback legado abaixo */ }
  }
  // Compatibilidade: inscrição começada antes desse campo virar lista —
  // sintetiza uma linha a partir dos campos antigos (hist_qual etc.), senão
  // quem já tinha preenchido perde o que digitou ao reabrir o link.
  const legacy: HistoricoOrgEntry = {
    qual: data?.hist_qual ?? '', org: data?.hist_org ?? '', duracao: data?.hist_duracao ?? '', quando: data?.hist_quando ?? '',
    lider_nome: data?.hist_lider_nome ?? '', lider_email: data?.hist_lider_email ?? '', lider_tel: data?.hist_lider_tel ?? '',
  }
  return [Object.values(legacy).some(v => typeof v === 'string' && v.trim()) ? legacy : HISTORICO_ORG_VAZIO]
}

function HistoricoOrgField({ data, leaderAnswers }: { data?: Record<string, string>; leaderAnswers: boolean }) {
  const d = useContext(DictCtx)
  const [rows, setRows] = useState<HistoricoOrgEntry[]>(() => parseHistoricoOrg(data))

  function updateRow(i: number, patch: Partial<HistoricoOrgEntry>) {
    setRows(prev => prev.map((r, idx) => idx === i ? { ...r, ...patch } : r))
  }
  function addRow() {
    setRows(prev => [...prev, { ...HISTORICO_ORG_VAZIO }])
  }
  function removeRow(i: number) {
    setRows(prev => prev.filter((_, idx) => idx !== i))
  }

  // Líder que responde a recomendação: o marcado, ou o da primeira experiência.
  const answering = leaderAnswers ? Math.max(0, rows.findIndex(r => r.recomenda)) : -1
  const filled = rows.map((r, i) => ({ ...r, recomenda: i === answering })).filter(r => r.qual.trim())
  const serialized = JSON.stringify(filled.map(({ recomenda, ...r }) => (recomenda ? { ...r, recomenda } : r)))
  const star = <span className="text-red-500 ml-0.5">*</span>
  const inputClass = "w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-gray-50"

  return (
    <div className="sm:col-span-2 space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-sm font-medium text-gray-700">{d.s10.hist_qual}</label>
        <span className="text-xs font-medium text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
          {t(d.s10.hist_contagem, { count: String(filled.length) })}
        </span>
      </div>
      {rows.map((row, i) => (
        <div key={i} className="relative rounded-xl border border-gray-200 bg-white p-3 space-y-2">
          {rows.length > 1 && (
            <button type="button" onClick={() => removeRow(i)} aria-label={d.s10.hist_remove}
              className="absolute top-2 right-2 text-gray-400 hover:text-red-500 text-sm">✕</button>
          )}
          {leaderAnswers && rows.length > 1 && (
            <label className={`flex min-h-11 items-center gap-2 pr-8 text-sm cursor-pointer ${i === answering ? 'font-semibold text-indigo-700' : 'text-gray-600'}`}>
              <input type="radio" checked={i === answering} className="size-4 accent-indigo-600"
                onChange={() => setRows(prev => prev.map((r, idx) => ({ ...r, recomenda: idx === i })))} />
              {d.s10.referencia_este_lider}
            </label>
          )}
          <div data-field="hist_qual">
            <input type="text" required={i === answering} value={row.qual} onChange={e => updateRow(i, { qual: e.target.value })}
              placeholder={d.s10.hist_qual} className={`${inputClass} pr-8`} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div data-field="hist_org">
              <label className="block text-xs text-gray-500 mb-0.5">{d.s10.hist_org}</label>
              <input type="text" value={row.org} onChange={e => updateRow(i, { org: e.target.value })} className={inputClass} />
            </div>
            <div data-field="hist_duracao">
              <label className="block text-xs text-gray-500 mb-0.5">{d.s10.hist_duracao}</label>
              <input type="text" value={row.duracao} onChange={e => updateRow(i, { duracao: e.target.value })} className={inputClass} />
            </div>
            <div data-field="hist_quando">
              <label className="block text-xs text-gray-500 mb-0.5">{d.s10.hist_quando}</label>
              <input type="text" value={row.quando} onChange={e => updateRow(i, { quando: e.target.value })} className={inputClass} />
            </div>
            <div data-field="hist_lider_nome">
              <label className="block text-xs text-gray-500 mb-0.5">{d.s10.hist_lider_nome}{i === answering && star}</label>
              <input type="text" required={i === answering} value={row.lider_nome} onChange={e => updateRow(i, { lider_nome: e.target.value })} className={inputClass} />
            </div>
            <div data-field="hist_lider_email" className="sm:col-span-2">
              <label className="block text-xs text-gray-500 mb-0.5">{d.s10.hist_lider_email}{i === answering && !hasPhone(row.lider_tel) && star}</label>
              <input type="email" required={i === answering && !hasPhone(row.lider_tel)} value={row.lider_email} onChange={e => updateRow(i, { lider_email: e.target.value })} className={inputClass} />
            </div>
            {/* DDI + máscara do país. Sem phoneName: o telefone vai só no JSON da
                lista (historico), não vira campo solto na seção. A key com o total
                de linhas remonta o campo ao remover uma linha (as linhas usam índice). */}
            <div data-field="hist_lider_tel" className="col-span-2 sm:col-span-3">
              <InternationalPhoneField key={`tel-${i}-${rows.length}`} label={d.s10.hist_lider_tel}
                defaultPhone={row.lider_tel} accentRing="ring-indigo-400"
                onChange={v => updateRow(i, { lider_tel: v })} />
            </div>
          </div>
        </div>
      ))}
      <button type="button" onClick={addRow}
        className="text-xs font-semibold text-indigo-600 hover:text-indigo-800">
        {d.s10.hist_add}
      </button>
      <input type="hidden" name="hist_lista" value={serialized} readOnly />
    </div>
  )
}

function S10Historico({ data, church }: {
  data?: Record<string, string>
  /** Respostas da seção 8: a escolha de quem responde e o contato do pastor. */
  church?: Record<string, string>
}) {
  const d = useContext(DictCtx)
  const askReference = canChooseLeader(useContext(HiddenCtx))
  const [resposta, setResposta] = useState(data?.teve_historico ?? '')
  const teve = resposta === 'sim'
  const [referenciaPor, setReferenciaPor] = useState(() => initialReference(church))
  const leaderAnswers = askReference && teve && referenciaPor === 'lider'
  // Sem escola nem projeto anterior, só resta o pastor: não precisa voltar à seção 8.
  const pastorAnswers = askReference && !!resposta && (!teve || referenciaPor === 'pastor')
  const [pastorPhone, setPastorPhone] = useState(church?.pastor_telefone ?? '')
  const pastorContactMissing = !church?.pastor_email?.trim() && !hasPhone(church?.pastor_telefone)
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s10.section} title={d.s10.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Select label={d.s10.teve_historico} name="teve_historico" configKey={askReference && church?.referencia_por === 'lider' ? undefined : 's10.teve_historico'}
            required defaultValue={data?.teve_historico}
            options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
            ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setResposta(e.target.value)} />
        </div>
        {askReference && teve && (
          <div className="sm:col-span-2 space-y-2">
            <ReferenceChoice value={referenciaPor} onChange={setReferenciaPor} />
            <p className="text-xs text-gray-600">{leaderAnswers ? d.s10.referencia_lider_hint : d.s10.referencia_pode_mudar}</p>
          </div>
        )}
        {askReference && resposta === 'nao' && <>
          <input type="hidden" name="referencia_por" value="pastor" />
          {church?.referencia_por === 'lider' && (
            <p className="sm:col-span-2 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">{d.s10.referencia_sem_lider}</p>
          )}
        </>}
        {pastorAnswers && pastorContactMissing && <>
          <Field label={`${d.s8.pastor_email}${church?.pastor_nome ? ` (${church.pastor_nome})` : ''}`} name="pastor_email" type="email" required={!hasPhone(pastorPhone)} />
          <InternationalPhoneField phoneName="pastor_telefone" countryName="pastor_telefone_country"
            label={d.s8.pastor_telefone} defaultCountryIso="BR" defaultPhone={church?.pastor_telefone} onChange={setPastorPhone} />
          <p className="sm:col-span-2 text-xs text-gray-600">{d.s8.pastor_hint}</p>
        </>}
        {teve && <>
          <HistoricoOrgField data={data} leaderAnswers={leaderAnswers} />
          <div className="sm:col-span-2">
            <InfoBox>{d.s10.infobox}</InfoBox>
          </div>
        </>}
      </div>
    </div>
  )
}

function S11Espiritual({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  const [fezPsico, setFezPsico] = useState(data?.psicologico !== undefined && data?.psicologico !== 'nao')
  const [fezRecup, setFezRecup] = useState(data?.recuperacao === 'sim')
  return (
    <div className="space-y-5">
      <SectionTitle number={d.s11.section} title={d.s11.title} />

      <div>
        <p className="text-sm font-semibold text-gray-700 mb-3">{d.s11.autoaval_title}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50">
                <th className="text-left px-3 py-2 font-medium text-gray-600 w-1/2">
                  {d.lang === 'pt' ? 'Área' : d.lang === 'en' ? 'Area' : 'Área'}
                </th>
                {d.s11.autoaval_cols.map(col => (
                  <th key={col} className="text-center px-2 py-2 font-medium text-gray-600 text-xs">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {d.s11.autoaval_areas.map((area, idx) => {
                const key = `autoaval_${AREAS_AUTOAVALIACAO_KEYS[idx]}`
                const saved = data?.[key]
                return (
                  <tr key={area} className="hover:bg-gray-50">
                    <td className="px-3 py-2 text-gray-700">{area}</td>
                    {['otimo', 'bom', 'regular', 'melhorar'].map(val => (
                      <td key={val} className="text-center px-2 py-2">
                        <input type="radio" name={key} value={val} required
                          defaultChecked={saved === val}
                          className="accent-indigo-600" />
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        <div className="mt-2 border-t pt-3"><p className="text-sm font-semibold text-gray-700">{d.s11.vida_section}</p></div>
        <Field label={d.s11.tempo_convertido} name="tempo_convertido"
          defaultValue={data?.tempo_convertido} required />
        <TextArea label={d.s11.conversao} name="conversao"
          defaultValue={data?.conversao} required rows={4} />
        <TextArea label={d.s11.vida_deus} name="vida_deus"
          defaultValue={data?.vida_deus} required rows={3} />
        <TextArea label={d.s11.devocional} name="devocional"
          defaultValue={data?.devocional} rows={3} />
        <TextArea label={d.s11.crescimento_espiritual} name="crescimento_espiritual"
          defaultValue={data?.crescimento_espiritual} rows={3} />

        <div className="mt-2 border-t pt-3"><p className="text-sm font-semibold text-gray-700">{d.s11.chamado_section}</p></div>
        <Select label={d.s11.chamado} name="chamado" required
          defaultValue={data?.chamado}
          options={[
            { value: 'sim', label: d.s11.chamado_opts[0] },
            { value: 'em_discernimento', label: d.s11.chamado_opts[1] },
            { value: 'nao', label: d.s11.chamado_opts[2] },
          ]} />
        <TextArea label={d.s11.chamado_descricao} name="chamado_descricao"
          defaultValue={data?.chamado_descricao} rows={3} />
        <TextArea label={d.s11.visao_missoes} name="visao_missoes"
          defaultValue={data?.visao_missoes} rows={3} />

        <div className="mt-2 border-t pt-3"><p className="text-sm font-semibold text-gray-700">{d.s11.emocional_section}</p></div>
        <Select label={d.s11.psicologico} name="psicologico" required configKey="s11.psicologico"
          defaultValue={data?.psicologico}
          options={[
            { value: 'sim_faz', label: d.s11.psico_sim_faz },
            { value: 'sim_fez', label: d.s11.psico_sim_fez },
            { value: 'nao', label: d.s11.psico_nao },
          ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setFezPsico(e.target.value !== 'nao')} />
        {fezPsico && (
          <TextArea label={d.s11.diagnostico_emocional} configKey="s11.diagnostico_emocional"
            name="diagnostico_emocional" defaultValue={data?.diagnostico_emocional} rows={3} />
        )}
        <Select label={d.s11.acompanhamento_pastoral} name="acompanhamento_pastoral"
          defaultValue={data?.acompanhamento_pastoral}
          options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} />

        <div className="mt-2 border-t pt-3"><p className="text-sm font-semibold text-gray-700">{d.s11.recuperacao_section}</p></div>
        <Select label={d.s11.recuperacao} name="recuperacao" configKey="s11.recuperacao"
          defaultValue={data?.recuperacao}
          options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setFezRecup(e.target.value === 'sim')} />
        {fezRecup && <>
          <Field label={d.s11.recuperacao_detalhes} name="recuperacao_detalhes" configKey="s11.recuperacao_detalhes"
            defaultValue={data?.recuperacao_detalhes} />
          <TextArea label={d.s11.recuperacao_hoje} name="recuperacao_hoje" configKey="s11.recuperacao_hoje"
            defaultValue={data?.recuperacao_hoje} rows={3} />
        </>}
      </div>
    </div>
  )
}

function S12Saude({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  const [usaMed, setUsaMed] = useState(data?.usa_medicamento === 'sim')
  const [planoSaude, setPlanoSaude] = useState(data?.plano_saude === 'sim')
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s12.section} title={d.s12.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <TextArea label={d.s12.saude_geral} name="saude_geral" configKey="s12.saude_geral"
            defaultValue={data?.saude_geral} rows={3} />
        </div>
        <Field label={d.s12.alergias} name="alergias" configKey="s12.alergias" defaultValue={data?.alergias} />
        <Field label={d.s12.restricao_alimentar} name="restricao_alimentar" configKey="s12.restricao_alimentar" defaultValue={data?.restricao_alimentar} />
        <Field label={d.s12.limitacao_fisica} name="limitacao_fisica" configKey="s12.limitacao_fisica" defaultValue={data?.limitacao_fisica} />
        <H id="s12.cirurgias"><div className="sm:col-span-2">
          <Field label={d.s12.cirurgias} name="cirurgias" configKey="s12.cirurgias" defaultValue={data?.cirurgias} />
        </div></H>

        <H id="s12.usa_medicamento"><div className="sm:col-span-2 mt-2 border-t pt-3">
          <Select label={d.s12.usa_medicamento} name="usa_medicamento" required configKey="s12.usa_medicamento"
            defaultValue={data?.usa_medicamento}
            options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
            ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setUsaMed(e.target.value === 'sim')} />
        </div></H>
        {usaMed && <>
          <Field label={d.s12.med_nome} name="med_nome" defaultValue={data?.med_nome} />
          <Field label={d.s12.med_motivo} name="med_motivo" defaultValue={data?.med_motivo} />
          <Field label={d.s12.med_dosagem} name="med_dosagem" defaultValue={data?.med_dosagem} />
          <Select label={d.s12.med_receita} name="med_receita" defaultValue={data?.med_receita} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} />
        </>}

        <H id="s12.plano_saude"><div className="sm:col-span-2 mt-2 border-t pt-3">
          <Select label={d.s12.plano_saude} name="plano_saude" configKey="s12.plano_saude" defaultValue={data?.plano_saude} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setPlanoSaude(e.target.value === 'sim')} />
        </div></H>
        {planoSaude && (
          <Field label={d.s12.plano_saude_qual} name="plano_saude_qual" defaultValue={data?.plano_saude_qual} />
        )}
        <div className="sm:col-span-2">
          <TextArea label={d.s12.emergencia_medica} name="emergencia_medica"
            defaultValue={data?.emergencia_medica} rows={2} />
        </div>
      </div>
    </div>
  )
}

function S13Legal({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  const [temAntecedente, setTemAntecedente] = useState(data?.antecedente === 'sim')
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s13.section} title={d.s13.title} />
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <Select label={d.s13.antecedente} name="antecedente" required configKey="s13.antecedente"
            defaultValue={data?.antecedente}
            options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
            ]} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setTemAntecedente(e.target.value === 'sim')} />
        </div>
        {temAntecedente && (
          <div className="sm:col-span-2">
            <TextArea label={d.s13.antecedente_descricao} name="antecedente_descricao"
              defaultValue={data?.antecedente_descricao} rows={3} />
          </div>
        )}
        <div className="sm:col-span-2">
          <Select label={d.s13.pendencia_juridica} name="pendencia_juridica" required configKey="s13.pendencia_juridica"
            defaultValue={data?.pendencia_juridica}
            options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
            ]} />
        </div>
        <div className="sm:col-span-2">
          <Select label={d.s13.restricao_legal} configKey="s13.restricao_legal"
            name="restricao_legal" defaultValue={data?.restricao_legal}
            options={[
              { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
            ]} />
        </div>
        <div className="sm:col-span-2">
          <div className="space-y-2 mt-2">
            {d.s13.decls.map((decl, i) => (
              <label key={i} className="flex items-start gap-3 p-3 rounded-xl border border-gray-100 cursor-pointer hover:border-indigo-200">
                <input type="checkbox" name={['decl_verdadeiro', 'decl_compromisso', 'decl_referencias'][i]} value="sim"
                  defaultChecked={data?.[['decl_verdadeiro', 'decl_compromisso', 'decl_referencias'][i]] === 'sim'}
                  required className="mt-0.5 accent-indigo-600 flex-shrink-0" />
                <span className="text-sm text-gray-700">{decl}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function S14Financeiro({ data }: { data?: Record<string, string> }) {
  const d = useContext(DictCtx)
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s14.section} title={d.s14.title} />
      <InfoBox>{d.s14.infobox}</InfoBox>
      <div className="grid sm:grid-cols-2 gap-4">
        <Select label={d.s14.apoio_tipo} name="apoio_tipo" required configKey="s14.apoio_tipo"
          defaultValue={data?.apoio_tipo}
          options={[
            { value: 'proprio', label: d.s14.at_proprio },
            { value: 'familia', label: d.s14.at_familia },
            { value: 'igreja', label: d.s14.at_igreja },
            { value: 'mantenedores', label: d.s14.at_mantenedores },
            { value: 'misto', label: d.s14.at_misto },
          ]} />
        <Select label={d.s14.ajuda_igreja} name="ajuda_igreja" configKey="s14.ajuda_igreja"
          defaultValue={data?.ajuda_igreja}
          options={[
            { value: 'sim', label: d.s14.ai_sim },
            { value: 'nao', label: d.s14.ai_nao },
            { value: 'em_conversa', label: d.s14.ai_em_conversa },
          ]} />
        <Select label={d.s14.pagar_tudo} name="pagar_tudo" required configKey="s14.pagar_tudo"
          defaultValue={data?.pagar_tudo}
          options={[
            { value: 'sim', label: d.s14.pt_sim },
            { value: 'parcialmente', label: d.s14.pt_parcialmente },
            { value: 'nao', label: d.s14.pt_nao },
          ]} />
        <Select label={d.s14.mantenedores} name="mantenedores" configKey="s14.mantenedores"
          defaultValue={data?.mantenedores}
          options={[
            { value: 'sim_ja_iniciou', label: d.s14.mt_sim_ja },
            { value: 'sim_nao_iniciou', label: d.s14.mt_sim_nao },
            { value: 'nao', label: d.s14.mt_nao },
          ]} />
        <div className="sm:col-span-2">
          <TextArea label={d.s14.situacao_financeira} configKey="s14.situacao_financeira"
            name="situacao_financeira" defaultValue={data?.situacao_financeira} required rows={4} />
        </div>
        <div className="sm:col-span-2">
          <Select label={d.s14.dividas} name="dividas" configKey="s14.dividas" defaultValue={data?.dividas} options={[
            { value: 'sim', label: d.opts.yes }, { value: 'nao', label: d.opts.no },
          ]} />
        </div>
      </div>
    </div>
  )
}

function S15Documentos({ hasRg, hasCnh, hasPassaporte, estrangeiro, sexo, documentUrls }: {
  hasRg: boolean; hasCnh: boolean; hasPassaporte: boolean; estrangeiro: boolean; sexo?: string; documentUrls?: DocumentUrls
}) {
  const d = useContext(DictCtx)
  // RG, CNH e "outro documento" servem igualmente como identificação — exige
  // só UM dos três (não pede foto de CPF: só o número, na seção 5, já
  // basta). Os badges/validação reagem em tempo real conforme os arquivos
  // vão sendo anexados (a validação de fato, cobrindo também o que já veio
  // salvo de uma visita anterior, mora no handleNext do componente pai).
  // Estrangeiro não tem RG/CNH/outro — só passaporte, obrigatório de verdade
  // (nativo via `required`, incluindo o que já foi salvo antes).
  const [hasRgFrenteFile, setHasRgFrenteFile] = useState(!!documentUrls?.doc_rg_frente)
  const [hasRgVersoFile, setHasRgVersoFile] = useState(!!documentUrls?.doc_rg_verso)
  const [hasCnhFile, setHasCnhFile] = useState(!!documentUrls?.doc_cnh)
  const [hasOutro1File, setHasOutro1File] = useState(!!documentUrls?.doc_outro_1)
  const [hasOutro2File, setHasOutro2File] = useState(!!documentUrls?.doc_outro_2)
  const [showSecondOutro, setShowSecondOutro] = useState(!!documentUrls?.doc_outro_2)
  const rgCompleta = hasRgFrenteFile && hasRgVersoFile
  const anyOutro = hasOutro1File || hasOutro2File
  const rgObrigatoria = hasRg && !hasCnhFile && !anyOutro
  const cnhObrigatoria = hasCnh && !rgCompleta && !anyOutro
  const outroObrigatoria = !rgCompleta && !hasCnhFile && !anyOutro

  const docs: Array<{
    name: string; label: string; required: boolean; icon: 'foto' | 'id'
    noNativeRequired?: boolean; onFileChange?: (f: File | null) => void
  }> = [
    { name: 'doc_foto', label: d.s15.doc_foto, required: true, icon: 'foto' },
    ...(hasRg ? [
      { name: 'doc_rg_frente', label: d.s15.doc_rg_frente_br, required: rgObrigatoria, icon: 'id' as const, noNativeRequired: true, onFileChange: (f: File | null) => setHasRgFrenteFile(!!f) },
      { name: 'doc_rg_verso', label: d.s15.doc_rg_verso_br, required: rgObrigatoria, icon: 'id' as const, noNativeRequired: true, onFileChange: (f: File | null) => setHasRgVersoFile(!!f) },
    ] : []),
    ...(hasCnh ? [
      { name: 'doc_cnh', label: d.s15.doc_cnh, required: cnhObrigatoria, icon: 'id' as const, noNativeRequired: true, onFileChange: (f: File | null) => setHasCnhFile(!!f) },
    ] : []),
    ...(!estrangeiro ? [
      { name: 'doc_outro_1', label: d.s15.doc_outro, required: outroObrigatoria, icon: 'id' as const, noNativeRequired: true, onFileChange: (f: File | null) => setHasOutro1File(!!f) },
      ...(showSecondOutro ? [{ name: 'doc_outro_2', label: d.s15.doc_outro, required: false, icon: 'id' as const, noNativeRequired: true, onFileChange: (f: File | null) => setHasOutro2File(!!f) }] : []),
    ] : []),
    ...(hasPassaporte ? [{ name: 'doc_passaporte', label: estrangeiro ? d.s15.doc_passaporte_estrangeiro : d.s15.doc_passaporte_br, required: estrangeiro, icon: 'id' as const }] : []),
  ]
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s15.section} title={d.s15.title} />
      <InfoBox>{d.s15.infobox}</InfoBox>
      <div className="grid grid-cols-1 gap-4">
        {docs.map(doc => (
          <FileInputField key={doc.name} name={doc.name} accept="image/jpeg,image/png,image/webp,application/pdf"
            required={doc.noNativeRequired ? false : doc.required} tone="indigo" onFileChange={doc.onFileChange}
            icon={doc.icon === 'foto' ? <Camera size={16} aria-hidden /> : <IdCard size={16} aria-hidden />}
            title={doc.label}
            badgeLabel={doc.required ? d.nav.doc_required : d.nav.doc_optional} readyLabel={d.nav.doc_ready}
            dropLabel={doc.icon === 'foto' ? d.nav.doc_drop_generic : d.nav.doc_drop_generic}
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
        ))}
      </div>
      {!estrangeiro && !showSecondOutro && (
        <button type="button" onClick={() => setShowSecondOutro(true)}
          className="text-xs font-semibold text-indigo-600 hover:text-indigo-800">
          + {d.s15.add_outro_doc}
        </button>
      )}
    </div>
  )
}

function S16Aceite({ data, guidelines }: { data?: Record<string, string>; guidelines?: string[] }) {
  const d = useContext(DictCtx)
  const finalNames = ['final_verdadeiro', 'final_ciente_avaliacao', 'final_sem_garantia', 'final_autorizo_contato', 'final_documentos_adicionais']
  return (
    <div className="space-y-4">
      <SectionTitle number={d.s16.section} title={d.s16.title} />
      <div className="space-y-3">
        <label className="flex items-start gap-3 p-4 rounded-xl border border-gray-200 hover:border-indigo-300 cursor-pointer bg-gray-50">
          <input type="checkbox" name="maior_18" value="sim"
            defaultChecked={data?.maior_18 === 'sim'} required
            className="mt-0.5 accent-indigo-600 flex-shrink-0" />
          <span className="text-sm font-medium text-gray-800">{d.s16.maior_18}</span>
        </label>
        {d.s16.finals.map((decl, i) => (
          <label key={finalNames[i]} className="flex items-start gap-3 p-3 rounded-xl border border-gray-100 hover:border-indigo-200 cursor-pointer">
            <input type="checkbox" name={finalNames[i]} value="sim"
              defaultChecked={data?.[finalNames[i]] === 'sim'} required
              className="mt-0.5 accent-indigo-600 flex-shrink-0" />
            <span className="text-sm text-gray-700">{decl} *</span>
          </label>
        ))}
        <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-100 hover:border-indigo-200 cursor-pointer">
          <input type="checkbox" name="aceite_historico_instituicoes" value="sim"
            defaultChecked={data?.aceite_historico_instituicoes === 'sim'} required
            className="mt-0.5 accent-indigo-600 flex-shrink-0" />
          <span className="text-sm text-gray-700">{d.s16.historico_consent} *</span>
        </label>
      </div>
      {!!guidelines?.length && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
          <div>
            <h3 className="font-bold text-amber-900">{d.s16.orientacoes_title}</h3>
            <p className="text-sm text-amber-800 mt-1">{d.s16.orientacoes_intro}</p>
          </div>
          <ul className="list-disc pl-5 space-y-1 text-sm text-amber-900">
            {guidelines.map((item, i) => <li key={i}>{item}</li>)}
          </ul>
          <label className="flex items-start gap-3 cursor-pointer border-t border-amber-200 pt-3">
            <input type="checkbox" name="aceite_orientacoes" value="sim"
              defaultChecked={data?.aceite_orientacoes === 'sim'} required
              className="mt-0.5 accent-amber-600 flex-shrink-0" />
            <span className="text-sm font-semibold text-amber-900">{d.s16.orientacoes_aceite} *</span>
          </label>
        </div>
      )}
    </div>
  )
}

// ── Tela intermediária obrigatória: pagamento + comprovante ────────────────
// Fica ENTRE a última seção do formulário e o envio de verdade — o formulário
// só é marcado como enviado depois que o comprovante é anexado com sucesso.
// Só aparece quando a escola configurou informações de pagamento.

// "2027-02-14" → "14/02/2027" sem passar por Date (fuso não pode mudar o dia).
function formatDateBR(date?: string): string {
  const [y, m, day] = (date ?? '').slice(0, 10).split('-')
  return y && m && day ? `${day}/${m}/${y}` : ''
}

function PaymentGateScreen({ slug, token, paymentInfo, pix, pricing, stay, alreadySubmitted, onComplete, onBack, d }: {
  slug: string; token: string; paymentInfo?: string | null; pix?: PixInfo | null
  pricing?: LodgingPricing | null; stay: { arrival?: string; departure?: string; people: number }
  /** Formulário já enviado antes — só anexa o comprovante, sem reenviar. */
  alreadySubmitted?: boolean
  onComplete: () => void
  /** Volta pro formulário — sem isso, um erro aqui (vaga esgotada, categoria
   * faltando) deixava a pessoa presa, sem como corrigir a seção 4. */
  onBack?: () => void
  d: FormDict
}) {
  const [status, setStatus] = useState<'idle' | 'sending'>('idle')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const total = pricing ? computeLodgingTotal(pricing, stay) : null
  // Leitura do comprovante no aparelho (igual ao formulário de evento — ver useReceiptCheck).
  const receipt = useReceiptCheck({ amount: total?.total ?? null, pixKey: pix?.key ?? null, beneficiary: pix?.beneficiary ?? null })
  const [needConfirm, setNeedConfirm] = useState(false)
  const confirmedRef = useRef(false)

  async function copyPixKey() {
    if (!pix) return
    try {
      await navigator.clipboard.writeText(pix.key)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt(d.submitted.pix_key, pix.key)
    }
  }

  function onReceiptFile(file: File | null) {
    setNeedConfirm(false)
    confirmedRef.current = false
    receipt.onFile(file)
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    setStatus('sending')
    setError('')
    const check = await receipt.settle()
    if (check?.verdict === 'nao_parece' && !confirmedRef.current) { setNeedConfirm(true); setStatus('idle'); return }
    const fd = new FormData(form)
    if (check) fd.set('comprovante_check', JSON.stringify({ ...check, ...(confirmedRef.current ? { confirmed: true } : {}) }))
    const receiptResult = await anexarComprovante(slug, token, fd)
    if ('error' in receiptResult) {
      setError(receiptResult.error ?? '')
      setStatus('idle')
      return
    }
    if (!alreadySubmitted) {
      const submitResult = await enviarFormulario(slug, token)
      if ('error' in submitResult) {
        setError(submitResult.error ?? '')
        setStatus('idle')
        return
      }
    }
    onComplete()
  }

  return (
    <div className="py-10 px-4 max-w-md mx-auto">
      <div className="text-center mb-6">
        <h2 className="text-2xl font-black text-gray-900 mb-2">{d.submitted.payment_title}</h2>
        <p className="text-sm text-gray-500">{d.submitted.payment_gate_hint}</p>
      </div>
      <div className="bg-green-50 border border-green-200 rounded-2xl p-6 text-left space-y-4">
        {pricing && (
          <div className="space-y-2">
            <h3 className="font-bold text-gray-900">{d.submitted.price_title}</h3>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-gray-600">{d.submitted.price_daily}</dt>
                <dd className="font-semibold text-gray-900 shrink-0">{formatBRL(pricing.dailyRate)}</dd>
              </div>
              {total ? (<>
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-600">{t(d.submitted.price_stay, { arrival: formatDateBR(stay.arrival), departure: formatDateBR(stay.departure), n: String(total.nights) })}</dt>
                  <dd className="font-semibold text-gray-900 shrink-0">{formatBRL(total.perPerson)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-gray-600">{d.submitted.price_people}</dt>
                  <dd className="font-semibold text-gray-900 shrink-0">{total.people === 2 ? d.submitted.price_people_couple : '1'}</dd>
                </div>
                <div className="flex justify-between gap-3 border-t border-green-200 pt-2 text-base">
                  <dt className="font-bold text-gray-900">{d.submitted.price_total}</dt>
                  <dd className="font-black text-green-800 shrink-0">{formatBRL(total.total)}</dd>
                </div>
                {total.capped && pricing.packageCap != null && (
                  <p className="text-xs text-gray-500">{t(d.submitted.price_capped, { cap: formatBRL(pricing.packageCap) })}</p>
                )}
              </>) : (
                <p className="text-xs text-amber-700">{d.submitted.price_missing_dates}</p>
              )}
            </dl>
          </div>
        )}
        {pix && (
          <div className={`space-y-2 ${pricing ? 'border-t border-green-200 pt-4' : ''}`}>
            <h3 className="font-bold text-gray-900">{d.submitted.pix_title}</h3>
            <dl className="space-y-1 text-sm">
              {pix.key_type && <div><dt className="inline text-gray-600">{d.submitted.pix_key_type}: </dt><dd className="inline font-medium text-gray-900">{pix.key_type}</dd></div>}
              {pix.beneficiary && <div><dt className="inline text-gray-600">{d.submitted.pix_beneficiary}: </dt><dd className="inline font-medium text-gray-900">{pix.beneficiary}</dd></div>}
            </dl>
            <div className="flex items-center gap-2 rounded-xl border border-green-300 bg-white p-2 pl-3">
              <span className="min-w-0 flex-1 break-all font-mono text-sm text-gray-900">{pix.key}</span>
              <button type="button" onClick={copyPixKey}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-green-700">
                {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                {copied ? d.submitted.pix_copied : d.submitted.pix_copy}
              </button>
            </div>
          </div>
        )}
        {paymentInfo && (
          <p className={`text-sm text-gray-700 whitespace-pre-wrap ${pricing || pix ? 'border-t border-green-200 pt-4' : ''}`}>{paymentInfo}</p>
        )}
        <form onSubmit={handleSubmit} className="space-y-3 border-t border-green-200 pt-4">
          <div>
            <label htmlFor="pagador_nome" className="block text-sm font-medium text-gray-700 mb-1">
              {d.submitted.payer_name}<span className="text-red-500 ml-0.5">*</span>
            </label>
            <input id="pagador_nome" name="pagador_nome" required autoComplete="name"
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-400 bg-white" />
          </div>
          <div>
            <FileInputField name="comprovante" required
              accept="application/pdf,image/jpeg,image/png,image/webp"
              tone="green" icon={<FileText size={16} aria-hidden />}
              title={d.submitted.receipt_label} subtitle={d.submitted.receipt_hint}
              badgeLabel={d.nav.doc_required} readyLabel={d.nav.doc_ready}
              dropLabel={d.nav.doc_drop_generic} dropHint={d.nav.doc_drop_hint} attachedLabel={d.nav.doc_attached}
              changeLabel={d.nav.change_file} removeLabel={d.nav.remove_file} onFileChange={onReceiptFile} />
          </div>
          <ReceiptCheckNotice state={receipt.state} amountLabel={total ? formatBRL(total.total) : '—'} labels={{
            running: d.submitted.receipt_check_running, ok: d.submitted.receipt_check_ok, okAmount: d.submitted.receipt_check_ok_amount,
            doubt: d.submitted.receipt_check_doubt, notReceipt: d.submitted.receipt_check_not_receipt, unreadable: d.submitted.receipt_check_unreadable,
          }} />
          <p className="rounded-lg bg-white/70 px-3 py-2 text-xs font-medium text-green-900">{d.submitted.confirmation_notice}</p>
          {error && <p className="text-sm text-red-600">{error}</p>}
          {needConfirm ? (
            <div className="space-y-2">
              <p className="text-xs text-gray-600">{d.submitted.receipt_check_confirm}</p>
              <button type="submit" disabled={status === 'sending'} onClick={() => { confirmedRef.current = true }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-green-600 bg-white px-4 py-3 text-sm font-semibold text-green-700 transition-colors hover:bg-green-50 disabled:opacity-60">
                {status === 'sending' && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {status === 'sending' ? d.submitted.receipt_sending : d.submitted.receipt_send_anyway}
              </button>
            </div>
          ) : (
            <button type="submit" disabled={status === 'sending'}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-green-700 disabled:opacity-60">
              {status === 'sending' && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {status === 'sending' ? (receipt.state.status === 'running' ? d.submitted.receipt_check_running : d.submitted.receipt_sending) : d.submitted.receipt_send}
            </button>
          )}
        </form>
      </div>
      {onBack && (
        <button type="button" onClick={onBack} disabled={status === 'sending'}
          className="mt-4 w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-50 disabled:opacity-60">
          ← {d.nav.back}
        </button>
      )}
    </div>
  )
}

// ── Tela de sucesso com geração de links ───────────────────────────────────

function SubmittedScreen({ slug, applicationId, schoolName, hiddenSet, d, eventInfo, eventInfoPdfUrl, leaderAnswers }: {
  /** O candidato escolheu a liderança de uma escola/projeto, e não o pastor. */
  leaderAnswers: boolean
  slug: string; applicationId: string; schoolName: string; hiddenSet: Set<string>; d: FormDict
  eventInfo?: string | null; eventInfoPdfUrl?: string | null
}) {
  const showPastorLink = !hiddenSet.has('s8.pastor_bloco')
  const showAmigoLink = !hiddenSet.has('s9.oculto')
  const showReferences = showPastorLink || showAmigoLink
  const [pastorLink, setPastorLink] = useState<string | null>(null)
  const [amigoLink, setAmigoLink] = useState<string | null>(null)
  const [loadingPastor, setLoadingPastor] = useState(false)
  const [loadingAmigo, setLoadingAmigo] = useState(false)
  const [copied, setCopied] = useState<'pastor' | 'amigo' | null>(null)

  async function gerarLink(tipo: 'pastor' | 'amigo') {
    if (tipo === 'pastor') setLoadingPastor(true)
    else setLoadingAmigo(true)
    try {
      const result = await gerarLinkReferencia(slug, applicationId, tipo)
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
        <HeartHandshake className="size-14 mx-auto mb-4 text-brand-500" />
        <h2 className="text-3xl font-black text-gray-900 mb-3">{d.submitted.title}</h2>
        <p className="text-gray-600 max-w-md mx-auto text-base leading-relaxed">
          {t(d.submitted.body, { school: schoolName })}
        </p>
      </div>

      {(eventInfo || eventInfoPdfUrl) && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-left max-w-md mx-auto space-y-3">
          <h3 className="font-bold text-gray-900 text-center">{d.submitted.event_info_title}</h3>
          {eventInfo && <p className="text-sm text-gray-700 whitespace-pre-wrap">{eventInfo}</p>}
          {eventInfoPdfUrl && (
            <a href={eventInfoPdfUrl} target="_blank" rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-2.5 px-4 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-xl transition-colors text-sm">
              <FileText size={16} aria-hidden /> {d.submitted.event_info_pdf}
            </a>
          )}
        </div>
      )}

      {showReferences && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-6 text-left max-w-md mx-auto space-y-4">
          <h3 className="font-bold text-gray-900 text-center">{d.submitted.next_title}</h3>
          <p className="text-sm text-gray-600 text-center">{leaderAnswers ? d.submitted.next_body_leader : d.submitted.next_body}</p>

          {/* Pastor */}
          {showPastorLink && (
            <div className="space-y-2">
              <button onClick={() => gerarLink('pastor')} disabled={loadingPastor}
                className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold rounded-xl transition-colors text-sm">
                {loadingPastor ? d.submitted.generating : pastorLink
                  ? (leaderAnswers ? d.submitted.new_leader : d.submitted.new_pastor)
                  : (leaderAnswers ? d.submitted.gen_leader : d.submitted.gen_pastor)}
              </button>
              {pastorLink && (
                <div className="flex items-center gap-2 bg-white border border-indigo-200 rounded-xl px-3 py-2">
                  <input readOnly value={pastorLink}
                    className="flex-1 text-xs text-gray-600 bg-transparent outline-none truncate" />
                  <button onClick={() => copyLink(pastorLink, 'pastor')}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap">
                    {copied === 'pastor' ? d.submitted.copied : d.submitted.copy}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Amigo */}
          {showAmigoLink && (
            <div className="space-y-2">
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
            </div>
          )}

          <p className="text-xs text-gray-400 text-center">{d.submitted.link_hint}</p>
        </div>
      )}
    </div>
  )
}

// ── Main component ──────────────────────────────────────────────────────────

type SectionDef = { id: number; component: React.ReactNode }

export function FormularioInscricao({
  slug, token, applicationId, schoolName, orgName, className, schoolType, prefill, initialSection = 1, initialData, hiddenFields, requiredOverrides, paymentInfo, eventInfo, eventInfoPdfUrl, initialLang, printMode, documentUrls, documents = [],
  lodgingCategories, pricing, pix, lodgingGuidelines, receiptOnly,
  canExit = true, sectionIncomplete = false,
}: Props) {
  const hiddenSet = useMemo(() => new Set(hiddenFields ?? []), [hiddenFields])
  const requiredMap = useMemo(() => requiredOverrides ?? {}, [requiredOverrides])
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [lang, setLangState] = useState<Lang>(normalizeLang(initialLang ?? prefill?.idioma))
  const d = getFormDict(lang)

  function setLang(l: Lang) {
    setLangState(l)
    const params = new URLSearchParams(searchParams.toString())
    params.set('lang', l)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  const hasDocuments = documents.length > 0
  const [docsComplete, setDocsComplete] = useState(documents.every(doc => doc.status !== 'pendente'))
  const [current, setCurrent] = useState(initialSection === DOCS_SECTION && !hasDocuments ? 16 : initialSection)
  const [saving, setSaving] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState(sectionIncomplete ? d.nav.section_incomplete : '')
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

  const [, setIsBrazilian] = useState(
    (localData.s5 as Record<string, string> | undefined)?.is_brasileiro !== 'nao'
  )

  const sections: SectionDef[] = [
    { id: 1,  component: <S1Nome prefill={prefill} data={localData.s1} /> },
    { id: 3,  component: <S3Termo data={localData.s3} schoolType={schoolType} /> },
    { id: 4,  component: <S4Escola schoolName={schoolName} orgName={orgName} className={className} data={localData.s4} schoolType={schoolType} lodgingCategories={lodgingCategories} /> },
    { id: 5,  component: <S5Dados prefill={prefill} data={localData.s5} onNationalityChange={setIsBrazilian}
        categoriaHospedagem={lodgingCategories ? localData.s4?.categoria_hospedagem : undefined} /> },
    { id: 6,  component: <S6Historia data={localData.s6} /> },
    { id: 7,  component: <S7Familia data={localData.s7} estadoCivilS5={localData.s5?.estado_civil}
        hideConjugeParticipa={!!lodgingCategories && localData.s4?.categoria_hospedagem === 'casal'} /> },
    { id: 8,  component: <S8Igreja data={localData.s8} /> },
    { id: 9,  component: <S9Referencia data={localData.s9} /> },
    { id: 10, component: <S10Historico data={localData.s10} church={localData.s8} /> },
    { id: 11, component: <S11Espiritual data={localData.s11} /> },
    { id: 12, component: <S12Saude data={localData.s12} /> },
    { id: 13, component: <S13Legal data={localData.s13} /> },
    { id: 14, component: <S14Financeiro data={localData.s14} /> },
    { id: 15, component: <S15Documentos
        hasRg={!!localData.s5?.rg?.trim()}
        hasCnh={!!localData.s5?.cnh?.trim()}
        hasPassaporte={!!localData.s5?.passaporte?.trim()}
        estrangeiro={localData.s5?.is_brasileiro === 'nao'}
        sexo={localData.s5?.sexo}
        documentUrls={documentUrls}
      /> },
    { id: 16, component: <S16Aceite data={localData.s16} guidelines={lodgingGuidelines} /> },
    ...(hasDocuments ? [{
      id: DOCS_SECTION, component: (
        <div className="space-y-4">
          <SectionTitle number={d.s16.section.replace(/\d+/, n => String(Number(n) + 1))} title={getOrgDocDict(lang).section_title} />
          {printMode ? <DocumentsPrintList documents={documents} /> : (
            <>
              <p className="text-sm text-gray-600">{getOrgDocDict(lang).intro}</p>
              <DocumentsToSign source={{ tipo: 'aluno', slug, token }} documents={documents} lang={lang} tone="indigo"
                defaultName={localData.s1?.nome ?? prefill?.nome} defaultCpf={localData.s5?.cpf}
                foreigner={localData.s5?.is_brasileiro === 'nao'}
                isMinor={(anosDesde(localData.s5?.data_nascimento ?? '') ?? 99) < 18}
                onProgress={setDocsComplete} />
            </>
          )}
        </div>
      ),
    }] : []),
  ]

  const visibleSections = sections.filter(s => !hiddenSet.has(`s${s.id}.oculto`))

  // Se a pessoa já preencheu até a última seção mas nunca terminou de anexar
  // o comprovante (fechou a aba, perdeu conexão, o navegador recarregou a
  // página em segundo plano...), reabrir o mesmo link deve voltar direto pra
  // tela de pagamento — não pra última seção do formulário de novo, que já
  // está toda preenchida e só confunde quem já passou por ali sem entender
  // que falta um passo.
  const lastSectionId = visibleSections[visibleSections.length - 1]?.id
  // Tela de pagamento obrigatória: texto de pagamento e/ou chave PIX configurados na escola.
  const hasPaymentStep = !!paymentInfo || !!pix
  // Sem categoria de hospedagem escolhida (rascunho de antes do campo existir)
  // não abre direto no pagamento: o comprovante seria recusado e a pessoa
  // precisa passar pela seção 4 de qualquer jeito.
  const [awaitingPayment, setAwaitingPayment] = useState(
    hasPaymentStep && !(initialData as Record<string, unknown> | undefined)?.payment_receipt
      && !!lastSectionId && initialSection >= lastSectionId && docsComplete
      && !(lodgingCategories && !localData.s4?.categoria_hospedagem)
  )

  if (printMode) {
    return (
      <DictCtx.Provider value={d}>
      <HiddenCtx.Provider value={hiddenSet}>
      <RequiredCtx.Provider value={requiredMap}>
      <HiddenStyles />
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
          {visibleSections.map(s => (
            <div key={s.id} className="pb-8 border-b border-gray-100 last:border-0 break-inside-avoid-page">
              {s.component}
            </div>
          ))}
        </div>
        {hasPaymentStep && (
          <div className="mt-8 bg-green-50 border border-green-200 rounded-2xl p-6 break-inside-avoid-page">
            <h3 className="font-bold text-gray-900 mb-1">{d.submitted.payment_title}</h3>
            <p className="text-xs text-gray-500 mb-3">
              Ao enviar a inscrição pelo site, o candidato vê esta mensagem e precisa anexar o
              comprovante de pagamento — é obrigatório, a inscrição só é registrada depois disso.
            </p>
            {pix && (
              <p className="text-sm text-gray-700 mb-2">
                PIX{pix.key_type ? ` (${pix.key_type})` : ''}: <strong>{pix.key}</strong>{pix.beneficiary ? ` — ${pix.beneficiary}` : ''}
              </p>
            )}
            {paymentInfo && <p className="text-sm text-gray-700 whitespace-pre-wrap">{paymentInfo}</p>}
            <div className="border-t border-green-200 mt-4 pt-4 space-y-3 print:hidden">
              <div>
                <FileInputField name="comprovante_preview"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  tone="green" icon={<FileText size={16} aria-hidden />}
                  title={d.submitted.receipt_label} subtitle={d.submitted.receipt_hint}
                  badgeLabel={d.nav.doc_required} readyLabel={d.nav.doc_ready}
                  dropLabel={d.nav.doc_drop_generic} dropHint={d.nav.doc_drop_hint} attachedLabel={d.nav.doc_attached}
                  changeLabel={d.nav.change_file} removeLabel={d.nav.remove_file} />
              </div>
              <button type="button" disabled
                className="w-full rounded-xl bg-green-600 px-4 py-3 text-sm font-semibold text-white opacity-60 cursor-not-allowed">
                {d.submitted.receipt_send}
              </button>
              <p className="text-xs text-gray-400 text-center">
                Envio desativado aqui — só funciona de verdade quando um candidato preenche o
                formulário real (esta é só uma pré-visualização, sem inscrição de verdade por trás).
              </p>
            </div>
          </div>
        )}
      </div>
      </RequiredCtx.Provider>
      </HiddenCtx.Provider>
      </DictCtx.Provider>
    )
  }

  const currentIndex = Math.max(0, visibleSections.findIndex(s => s.id === current))
  const isLast = currentIndex === visibleSections.length - 1
  const progress = Math.round(((currentIndex + 1) / visibleSections.length) * 100)

  async function handleBack() {
    if (currentIndex === 0) return
    const target = visibleSections[currentIndex - 1].id
    setSaving(true)
    try {
      // Seção 15 é só arquivo — salvarSecao apagaria os documentos já enviados
      // (viraria {} no jsonb). Usa a mesma action de upload do "Avançar" pra
      // não perder arquivos escolhidos nessa visita mas ainda não enviados —
      // sem isso, quem escolhia os arquivos e clicava em "Voltar" (em vez de
      // avançar) via-los sumirem ao retornar pra seção 15, já que eles nunca
      // tinham de fato subido pro Storage.
      if (visibleSections[currentIndex].id === DOCS_SECTION) {
        await atualizarSecaoAtual(slug, token, target).catch(() => {})
      } else if (visibleSections[currentIndex].id === 15) {
        if (formRef.current) {
          const fd = new FormData(formRef.current)
          await anexarDocumentos(slug, token, fd, target).catch(() => {})
        } else {
          await atualizarSecaoAtual(slug, token, target).catch(() => {})
        }
      } else if (formRef.current) {
        const fd = new FormData(formRef.current)
        const dataRecord: Record<string, string> = {}
        fd.forEach((v, k) => { if (typeof v === 'string') dataRecord[k] = v })
        setLocalData(prev => withStudentSection(prev, visibleSections[currentIndex].id, dataRecord))
        await salvarSecao(slug, token, visibleSections[currentIndex].id, dataRecord, target).catch(() => {})
      }
      setCurrent(target)
      setValidationAttempted(false)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setSaving(false)
    }
  }

  // Documento publicado enquanto a pessoa preenchia: recarrega para a etapa aparecer.
  async function reloadOnDocuments() {
    await atualizarSecaoAtual(slug, token, DOCS_SECTION)
    window.location.reload()
  }

  // O servidor achou uma seção anterior por concluir: leva até ela.
  function goToIncomplete(section: number) {
    setCurrent(section)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    throw new Error(d.nav.section_incomplete)
  }

  // O servidor recusou por campo em branco: rola até o primeiro.
  function failOnMissing(form: HTMLFormElement, missing: string[]) {
    form.querySelector<HTMLElement>(`[data-field="${missing[0]}"], [name="${missing[0]}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    throw new Error(d.nav.section_incomplete)
  }

  async function finish() {
    // Rascunho de antes do campo de categoria existir (ou que pulou a
    // seção 4): volta pra lá em vez de deixar o envio falhar no fim.
    if (lodgingCategories && !localData.s4?.categoria_hospedagem) {
      setCurrent(4)
      setError(d.s4.cat_required_error)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    // Vaga conferida ANTES da tela de pagamento — ninguém paga por uma
    // vaga que já acabou (ver checkSubmissionCapacity).
    const vagas = await conferirVagas(slug, token)
    if ('error' in vagas) {
      if ('incomplete' in vagas) goToIncomplete(vagas.section)
      if (vagas.section === DOCS_SECTION) await reloadOnDocuments()
      throw new Error(vagas.error)
    }
    // Se a escola configurou informações de pagamento, o envio de verdade
    // só acontece depois que o comprovante for anexado (PaymentGateScreen)
    // — sem isso não tem como tornar o comprovante obrigatório, já que a
    // tela de pagamento hoje só aparece depois do formulário enviado.
    // Comprovante já anexado numa tentativa anterior (o envio falhou
    // depois, ex: vaga esgotou no meio): envia direto, sem pedir de novo.
    if (hasPaymentStep && !(initialData as Record<string, unknown> | undefined)?.payment_receipt) {
      setAwaitingPayment(true)
    } else {
      const submitResult = await enviarFormulario(slug, token)
      if ('error' in submitResult) {
        if ('incomplete' in submitResult) goToIncomplete(submitResult.section)
        if (submitResult.section === DOCS_SECTION) await reloadOnDocuments()
        throw new Error(submitResult.error)
      }
      setSubmitted(true)
    }
  }

  async function handleNext(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget

    // Etapa das assinaturas: nada a salvar aqui, cada assinatura já foi registrada.
    if (visibleSections[currentIndex].id === DOCS_SECTION) {
      if (!docsComplete) { setError(getOrgDocDict(lang).missing_error); return }
      setSaving(true)
      setError('')
      try {
        await finish()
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

      // Validação customizada: seção 5 — ao menos um documento (RG, CNH, CPF
      // ou Passaporte) obrigatório entre os que a escola não escondeu;
      // estrangeiro só tem o campo de passaporte, que já é required no
      // próprio input. Se a escola escondeu todos, não há nada pra exigir aqui.
      if (visibleSections[currentIndex].id === 5 && fd.get('is_brasileiro') !== 'nao') {
        const rgVisible = !hiddenSet.has('s5.rg')
        const cnhVisible = !hiddenSet.has('s5.cnh')
        const cpfVisible = !hiddenSet.has('s5.cpf')
        const passaporteVisible = !hiddenSet.has('s5.passaporte')
        if (rgVisible || cnhVisible || cpfVisible || passaporteVisible) {
          const rg = rgVisible ? (fd.get('rg') as string)?.trim() : ''
          const cnh = cnhVisible ? (fd.get('cnh') as string)?.trim() : ''
          const cpf = cpfVisible ? (fd.get('cpf') as string)?.trim() : ''
          const passaporte = passaporteVisible ? (fd.get('passaporte') as string)?.trim() : ''
          if (!rg && !cnh && !cpf && !passaporte) {
            setError(d.s5.documentos_hint)
            setSaving(false)
            return
          }
        }
      }

      // Validação customizada: seção 8 — pastor email ou telefone obrigatório
      // (só quando o bloco de pastor não foi escondido pela config da escola e é
      // ele quem responde a recomendação)
      if (visibleSections[currentIndex].id === 8 && !hiddenSet.has('s8.pastor_bloco') && fd.get('referencia_por') !== 'lider') {
        const email = (fd.get('pastor_email') as string)?.trim()
        const tel = (fd.get('pastor_telefone') as string)?.trim()
        if (!email && (!tel || tel === '+55')) {
          setError(d.s8.pastor_hint)
          setSaving(false)
          return
        }
      }

      // Validação customizada: seção 4 — saída não pode ser antes da chegada
      // (o total da hospedagem é calculado por essas datas).
      if (visibleSections[currentIndex].id === 4) {
        const chegada = (fd.get('data_chegada') as string | null) ?? ''
        const saida = (fd.get('data_saida') as string | null) ?? ''
        if (chegada && saida && saida < chegada) {
          setError(d.s4.saida_antes_chegada)
          setSaving(false)
          return
        }
      }

      // Validação customizada: seção 5 — dados coerentes com a categoria de
      // hospedagem escolhida na seção 4 (casal = casado + nome do cônjuge;
      // masculina/feminina = sexo correspondente). Só checa campo visível.
      const categoria = lodgingCategories ? localData.s4?.categoria_hospedagem : undefined
      if (visibleSections[currentIndex].id === 5 && categoria) {
        if (categoria === 'casal' && !hiddenSet.has('s5.estado_civil')
          && (fd.get('estado_civil') !== 'casado' || !(fd.get('conjuge_nome') as string | null)?.trim())) {
          setError(d.s4.cat_casal_error)
          setSaving(false)
          return
        }
        const sexo = fd.get('sexo')
        if ((categoria === 'masculina' && sexo === 'F') || (categoria === 'feminina' && sexo === 'M')) {
          setError(t(d.s4.cat_sexo_error, { categoria: categoriaLabel(d, categoria) }))
          setSaving(false)
          return
        }
      }

      // Atualiza estado de nationalidade após salvar S5
      if (visibleSections[currentIndex].id === 5) {
        setIsBrazilian(fd.get('is_brasileiro') !== 'nao')
      }

      // Validação customizada: seção 15 — RG (frente + verso), CNH ou
      // "outro documento", pelo menos um completo. Não depende de hasRg/
      // hasCnh (o CPF não tem foto própria — ver S15Documentos) porque
      // "outro documento" é o fallback de quem só informou CPF ou nenhum
      // número na seção 5. O atributo required nativo não dá pra usar aqui
      // (exigiria sempre os mesmos campos ao mesmo tempo), então a checagem
      // roda aqui, olhando tanto o que veio nesse envio (fd) quanto o que já
      // estava salvo de uma visita anterior (documentUrls). Estrangeiro não
      // entra aqui — passaporte já é required nativo.
      if (visibleSections[currentIndex].id === 15 && localData.s5?.is_brasileiro !== 'nao') {
        const hasDoc = (key: string) => {
          const file = fd.get(key)
          if (file instanceof File && file.size > 0) return true
          if (fd.get(`remove_${key}`) === '1') return false
          return !!documentUrls?.[key]
        }
        const rgOk = hasDoc('doc_rg_frente') && hasDoc('doc_rg_verso')
        const cnhOk = hasDoc('doc_cnh')
        const outroOk = hasDoc('doc_outro_1') || hasDoc('doc_outro_2')
        if (!rgOk && !cnhOk && !outroOk) {
          setError(d.s15.doc_id_required_error)
          setSaving(false)
          return
        }
      }

      const dataRecord: Record<string, string> = {}
      fd.forEach((v, k) => { if (typeof v === 'string') dataRecord[k] = v })
      const target = isLast ? visibleSections[currentIndex].id : visibleSections[currentIndex + 1].id

      // Seção 15 é só upload de arquivo — salvarSecao não serve pra isso (o
      // File nunca vira nada útil dentro de um jsonb); usa a action dedicada
      // que sobe os arquivos pro Storage de verdade.
      if (visibleSections[currentIndex].id === 15) {
        const uploadResult = await anexarDocumentos(slug, token, fd, target)
        if ('missing' in uploadResult && uploadResult.missing) failOnMissing(form, uploadResult.missing)
        if ('error' in uploadResult) throw new Error(uploadResult.error)
      } else {
        const data: Record<string, unknown> = {}
        fd.forEach((v, k) => { data[k] = v })
        const saveResult = await salvarSecao(slug, token, visibleSections[currentIndex].id, data, target)
        if (!('error' in saveResult)) {
          setLocalData(prev => withStudentSection(prev, visibleSections[currentIndex].id, dataRecord))
        }
        if ('missing' in saveResult && saveResult.missing) failOnMissing(form, saveResult.missing)
        if ('error' in saveResult) throw new Error(saveResult.error)
      }

      if (isLast) {
        await finish()
      } else {
        setCurrent(visibleSections[currentIndex + 1].id)
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : d.nav.error_save)
    } finally {
      setSaving(false)
    }
  }

  if (!submitted && ((awaitingPayment && hasPaymentStep) || receiptOnly)) {
    return (
      <PaymentGateScreen
        slug={slug}
        token={token}
        paymentInfo={paymentInfo}
        pix={pix}
        pricing={pricing}
        stay={{
          arrival: localData.s4?.data_chegada,
          departure: localData.s4?.data_saida,
          people: lodgingCategories && localData.s4?.categoria_hospedagem === 'casal' ? 2 : 1,
        }}
        alreadySubmitted={receiptOnly}
        onComplete={() => { setAwaitingPayment(false); setSubmitted(true) }}
        onBack={receiptOnly ? undefined : () => { setAwaitingPayment(false); setError('') }}
        d={d}
      />
    )
  }

  if (submitted) {
    return <SubmittedScreen slug={slug} applicationId={applicationId} schoolName={schoolName} hiddenSet={hiddenSet} d={d}
      leaderAnswers={canChooseLeader(hiddenSet) && localData.s8?.referencia_por === 'lider'}
      eventInfo={eventInfo} eventInfoPdfUrl={eventInfoPdfUrl} />
  }

  return (
    <DictCtx.Provider value={d}>
    <HiddenCtx.Provider value={hiddenSet}>
    <RequiredCtx.Provider value={requiredMap}>
    <HiddenStyles />
    <div>
      <div className="sticky top-0 z-20 -mx-4 sm:-mx-6 md:-mx-8 -mt-4 sm:-mt-6 md:-mt-8 px-4 sm:px-6 md:px-8 pt-4 sm:pt-6 md:pt-8 pb-3 bg-white/95 backdrop-blur-sm rounded-t-2xl border-b border-gray-100 mb-6">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-gray-500">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-indigo-50 text-indigo-600 font-bold text-[11px]">
              {currentIndex + 1}
            </span>
            {t(d.nav.section_of, { n: String(currentIndex + 1), total: String(visibleSections.length) })}
          </span>
          <div className="flex items-center gap-3">
            <LangSwitcher lang={lang} onChange={setLang} tone="indigo" />
            {canExit && (
              <ConfirmDialog
                title={d.nav.exit_confirm_title}
                message={d.nav.exit_confirm_message}
                confirmLabel={d.nav.exit_confirm_confirm}
                cancelLabel={d.nav.exit_confirm_cancel}
                variant="warning"
                onConfirm={() => router.push(`/${slug}`)}
              >
                {/* Mesmo ajuste do formulário de obreiro — texto cinza
                    discreto do lado dos botões coloridos de idioma passava
                    despercebido. */}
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
          <span className="text-xs font-bold text-indigo-600">{progress}%</span>
        </div>
        <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
          <div className="h-full bg-indigo-500 rounded-full transition-all duration-500"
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
        {visibleSections[currentIndex].component}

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
            className="flex-1 px-8 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors text-center">
            {saving ? d.nav.saving : isLast ? d.nav.submit : d.nav.next}
          </button>
        </div>
      </div>
    </div>
    </RequiredCtx.Provider>
    </HiddenCtx.Provider>
    </DictCtx.Provider>
  )
}
