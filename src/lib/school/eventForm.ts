// Formulário de inscrição de EVENTO por blocos — alternativa enxuta ao
// formulário de escola de 16 seções (FormularioInscricao). O organizador liga
// só os blocos que precisa: do evento pequeno e gratuito (só "Seus dados" +
// termos) ao evento com família, hospedagem e pagamento.
//
// Config em form_config.event_form (schools e/ou school_classes — a da turma
// vence a da escola, igual resolveFormConfig). Sem event_form o evento
// continua no formulário antigo, pra não mudar eventos que já estão no ar.
//
// Sem imports de servidor: usado tanto no formulário (cliente) quanto nas
// actions/admin (servidor).

import { computeLodgingTotal } from './lodgingPrice'

export type EventBlocks = {
  /** "Quem vem com você": o responsável inscreve cônjuge e filhos no mesmo pedido. */
  familia: boolean
  /** Período (chegada/saída) e tipo de acomodação, com vagas por categoria. */
  hospedagem: boolean
  /** Contato de emergência + saúde básica (alergia, restrição, medicamento) de cada pessoa. */
  saude: boolean
  /** Pergunta opcional de igreja / base de origem em "Seus dados". */
  igreja_base: boolean
}

/** Faixa de preço por idade: até `max_age` anos (null = sem teto) paga `percent`% do valor. */
export type AgeBand = { max_age: number | null; percent: number }

export type CheckinMode = 'chegada' | 'diario'
export type EventPaymentMode = 'manual' | 'automatico'

export type EventFormConfig = {
  blocks: EventBlocks
  /** Termos de evento, um por item. Vazio = termos padrão (traduzidos, ver i18n/eventForm). */
  terms: string[]
  /** Vazio = todo mundo paga o valor inteiro. */
  age_bands: AgeBand[]
  /** Com hospedagem ligada: valor por pessoa de quem vem SEM hospedagem (day use).
   * Null = não existe essa opção, toda inscrição é com hospedagem. */
  day_use_price: number | null
  /** Check-in na porta pelo QR: só na chegada ou um por dia (presença diária). */
  checkin_mode: CheckinMode
  /** Automático = Pix pelo gateway da base (se configurado); senão cai no manual. */
  payment_mode: EventPaymentMode
}

export const DEFAULT_AGE_BANDS: AgeBand[] = [
  { max_age: 5, percent: 0 },
  { max_age: 12, percent: 50 },
  { max_age: null, percent: 100 },
]

export const DEFAULT_EVENT_FORM: EventFormConfig = {
  blocks: { familia: true, hospedagem: true, saude: true, igreja_base: true },
  terms: [],
  age_bands: DEFAULT_AGE_BANDS,
  day_use_price: null,
  checkin_mode: 'chegada',
  payment_mode: 'manual',
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** Lê o jsonb gravado (pode estar incompleto/antigo) completando com os padrões. Null = sem formulário de evento. */
export function normalizeEventForm(raw: unknown): EventFormConfig | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<EventFormConfig> & { blocks?: Partial<EventBlocks> }
  const blocks = { ...DEFAULT_EVENT_FORM.blocks, ...(r.blocks ?? {}) }
  const bands = Array.isArray(r.age_bands)
    ? r.age_bands
      .map(b => ({ max_age: toNumberOrNull(b?.max_age), percent: Math.min(100, Math.max(0, toNumberOrNull(b?.percent) ?? 100)) }))
      .sort((a, b) => (a.max_age ?? Infinity) - (b.max_age ?? Infinity))
    : DEFAULT_AGE_BANDS
  return {
    blocks: {
      familia: !!blocks.familia,
      hospedagem: !!blocks.hospedagem,
      saude: !!blocks.saude,
      igreja_base: !!blocks.igreja_base,
    },
    terms: Array.isArray(r.terms) ? r.terms.map(t => String(t).trim()).filter(Boolean) : [],
    age_bands: bands,
    day_use_price: toNumberOrNull(r.day_use_price),
    checkin_mode: r.checkin_mode === 'diario' ? 'diario' : 'chegada',
    payment_mode: r.payment_mode === 'automatico' ? 'automatico' : 'manual',
  }
}

export function resolveEventFormConfig(
  schoolConfig: { event_form?: unknown } | null | undefined,
  classConfig: { event_form?: unknown } | null | undefined,
): EventFormConfig | null {
  return normalizeEventForm(classConfig?.event_form) ?? normalizeEventForm(schoolConfig?.event_form)
}

// ── Idade e faixas ──────────────────────────────────────────────────────────

function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

/** Idade (anos completos) em `refDate` (YYYY-MM-DD; padrão hoje). Sem Date pra o fuso não mudar o dia. */
export function ageOn(birthDate: string | null | undefined, refDate?: string | null): number | null {
  if (!birthDate) return null
  const [by, bm, bd] = birthDate.slice(0, 10).split('-').map(Number)
  const [ry, rm, rd] = (refDate?.slice(0, 10) || todayISO()).split('-').map(Number)
  if (!by || !bm || !bd || !ry) return null
  let age = ry - by
  if (rm < bm || (rm === bm && rd < bd)) age--
  return age >= 0 ? age : null
}

export function bandFor(age: number | null, bands: AgeBand[]): AgeBand {
  const full: AgeBand = { max_age: null, percent: 100 }
  if (age == null || !bands.length) return full
  return bands.find(b => b.max_age == null || age <= b.max_age) ?? full
}

/** Limites de cada faixa pra mostrar ("0 a 5 anos", "13 anos ou mais"). */
export function bandRanges(bands: AgeBand[]): { min: number; max: number | null; percent: number }[] {
  let min = 0
  return bands.map(b => {
    const range = { min, max: b.max_age, percent: b.percent }
    min = (b.max_age ?? min) + 1
    return range
  })
}

// ── Preço ───────────────────────────────────────────────────────────────────

export type EventPricingInput = {
  /** school_classes.daily_rate — diária por pessoa (com hospedagem). */
  dailyRate: number | null
  /** school_classes.base_cost — pacote do período por pessoa (teto da diária) ou valor da inscrição. */
  packagePrice: number | null
  /** event_form.day_use_price — quem vem sem hospedagem. */
  dayUsePrice: number | null
  ageBands: AgeBand[]
  /** school_classes.starts_at — a idade da faixa é a do primeiro dia do evento. */
  eventStart: string | null
}

export type EventPricePerson = { nome: string; data_nascimento?: string | null }

export type EventPriceLine = {
  nome: string
  age: number | null
  percent: number
  /** Valor inteiro por pessoa antes da faixa de idade. */
  base: number
  amount: number
}

export type EventPrice = {
  lines: EventPriceLine[]
  total: number
  /** Noites cobradas pela diária (só com hospedagem + diária). */
  nights: number | null
  /** Diária × noites passou do pacote e foi limitada a ele. */
  capped: boolean
  /** Com diária, mas sem datas de chegada/saída ainda — não dá pra calcular. */
  missingDates: boolean
}

export function computeEventPrice(
  pricing: EventPricingInput,
  stay: {
    /** Bloco de hospedagem ligado no evento. */
    lodgingBlock: boolean
    /** A inscrição é com hospedagem (sempre true se não houver opção sem). */
    withLodging: boolean
    arrival?: string | null
    departure?: string | null
    people: EventPricePerson[]
  },
): EventPrice {
  let base = 0
  let nights: number | null = null
  let capped = false
  let missingDates = false

  if (stay.lodgingBlock && stay.withLodging) {
    if (pricing.dailyRate != null) {
      const lodging = computeLodgingTotal(
        { dailyRate: pricing.dailyRate, packageCap: pricing.packagePrice },
        { arrival: stay.arrival, departure: stay.departure, people: 1 },
      )
      if (lodging) {
        base = lodging.perPerson
        nights = lodging.nights
        capped = lodging.capped
      } else {
        missingDates = true
      }
    } else {
      base = pricing.packagePrice ?? 0
    }
  } else if (stay.lodgingBlock) {
    base = pricing.dayUsePrice ?? 0
  } else {
    base = pricing.packagePrice ?? 0
  }

  const lines = stay.people.map(person => {
    const age = ageOn(person.data_nascimento, pricing.eventStart)
    const percent = bandFor(age, pricing.ageBands).percent
    return { nome: person.nome, age, percent, base, amount: Math.round(base * percent) / 100 }
  })
  const total = Math.round(lines.reduce((sum, l) => sum + l.amount, 0) * 100) / 100
  return { lines, total, nights, capped, missingDates }
}

// ── Dados gravados (school_applications.form_data.ev) ──────────────────────
//
// Os dados do RESPONSÁVEL ficam nas mesmas chaves do formulário de escola
// (s1.nome, s5.email/celular/cpf/sexo/data_nascimento/emergencia_*,
// s4.data_chegada/data_saida/categoria_hospedagem, s12.alergias...), assim
// Inscrições, aprovação, vagas, pedido de hospedagem e reconhecimento de
// pessoa continuam funcionando sem mudança. O que é só do evento vai em `ev`.

export type EventRelation = 'conjuge' | 'filho' | 'dependente'

export type EventMember = {
  /** Id estável no cliente (chave de lista). */
  key: string
  nome: string
  parentesco: EventRelation
  data_nascimento: string
  sexo: 'M' | 'F' | ''
  cpf?: string
  email?: string
  celular?: string
  alergias?: string
  restricao_alimentar?: string
  medicamento?: string
  condicao?: string
}

export type EventFormData = {
  v: 1
  modo?: 'individual' | 'familia'
  familia?: EventMember[]
  /** Só com bloco de hospedagem: 'sem' = day use. */
  hospedagem?: 'com' | 'sem'
  aceite_termos?: 'sim'
  aceite_menores?: 'sim'
  aceite_orientacoes?: 'sim'
  /** Idioma em que a pessoa preencheu (pt/en/es) — e-mails seguem ele. */
  lang?: string
  /** Total de pessoas da inscrição (responsável + família) — vagas contam por isso. */
  pessoas?: number
  /** Só nas inscrições de FAMILIAR, criadas no envio a partir da do responsável. */
  membro?: { responsavel_application_id: string; responsavel_nome: string; parentesco: EventRelation }
  /** Pago pelo Pix automático (gateway) — sem comprovante. */
  pagamento?: { modo: 'automatico'; valor: number; pago_em: string; cobranca_id: string }
  /** Valor calculado no envio (o que a equipe confere no comprovante). */
  valor?: { total: number; lines: EventPriceLine[]; nights: number | null } | null
}

export function readEventData(formData: Record<string, unknown> | null | undefined): EventFormData | null {
  const ev = formData?.ev
  return ev && typeof ev === 'object' ? ev as EventFormData : null
}

export function isEventMemberApplication(formData: Record<string, unknown> | null | undefined): boolean {
  return !!readEventData(formData)?.membro
}

export function eventMembers(ev: EventFormData | null | undefined): EventMember[] {
  return ev?.modo === 'familia' ? (ev.familia ?? []).filter(m => m.nome?.trim()) : []
}

/** Acomodação deduzida de quem vem: sozinho = pelo sexo; só com o cônjuge = casal; com filhos/dependentes = família. */
export function eventLodgingCategory(sexo: string | undefined, members: EventMember[]): 'masculina' | 'feminina' | 'casal' | 'familia' | null {
  if (members.length === 0) return sexo === 'M' ? 'masculina' : sexo === 'F' ? 'feminina' : null
  if (members.length === 1 && members[0].parentesco === 'conjuge') return 'casal'
  return 'familia'
}

/** Quem paga/ocupa vaga na inscrição: o responsável (s1/s5) + a família (ev.familia). */
export function eventPeople(formData: Record<string, unknown> | null | undefined): EventPricePerson[] {
  const s1 = (formData?.s1 as Record<string, string> | undefined) ?? {}
  const s5 = (formData?.s5 as Record<string, string> | undefined) ?? {}
  return [
    { nome: s1.nome ?? '', data_nascimento: s5.data_nascimento },
    ...eventMembers(readEventData(formData)).map(m => ({ nome: m.nome, data_nascimento: m.data_nascimento })),
  ]
}

export function priceForFormData(
  config: EventFormConfig,
  pricing: EventPricingInput,
  formData: Record<string, unknown> | null | undefined,
): EventPrice {
  const s4 = (formData?.s4 as Record<string, string> | undefined) ?? {}
  return computeEventPrice(pricing, {
    lodgingBlock: config.blocks.hospedagem,
    withLodging: readEventData(formData)?.hospedagem !== 'sem',
    arrival: s4.data_chegada,
    departure: s4.data_saida,
    people: eventPeople(formData),
  })
}

/** CPF com dígitos verificadores válidos (11 dígitos, não todos iguais). */
export function isValidCpf(raw: string | null | undefined): boolean {
  const d = (raw ?? '').replace(/\D/g, '')
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const check = (len: number) => {
    let sum = 0
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i)
    const r = (sum * 10) % 11
    return r === 10 ? 0 : r
  }
  return check(9) === Number(d[9]) && check(10) === Number(d[10])
}

export function formatCpf(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11)
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1-$2')
}
