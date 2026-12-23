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

import { computeLodgingTotal, countNights } from './lodgingPrice'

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

/** Como o valor do pacote é cobrado: por pessoa (período todo), por dia
 * escolhido pela pessoa, ou por noite (pelas datas de chegada e saída). */
export type PackageUnit = 'pessoa' | 'dia' | 'noite'

/** Pacote do evento (ex.: "Só o evento", "Evento + hospedagem", "Um dia").
 * Cada pessoa da inscrição escolhe um. Com `lodging`, o formulário pergunta
 * datas e acomodação só pra quem escolheu esse pacote. */
export type EventPackage = {
  id: string
  title: string
  description: string
  price: number
  unit: PackageUnit
  lodging: boolean
  /** Máximo de pessoas nesse pacote (null = sem limite próprio). */
  capacity: number | null
}

/** Adicional avulso que cada pessoa marca por cima do pacote (camiseta, traslado...). */
export type EventAddon = { id: string; title: string; description: string; price: number }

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
  /** Pacotes do evento. Vazio = preço antigo (valor base/diária da turma + day use). */
  packages: EventPackage[]
  adicionais: EventAddon[]
  /** Com vaga esgotada, a pessoa pode terminar a inscrição na lista de espera (sem pagar). */
  waitlist: boolean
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
  packages: [],
  adicionais: [],
  waitlist: true,
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function cleanId(value: unknown, i: number, prefix: string): string {
  const id = typeof value === 'string' ? value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) : ''
  return id || `${prefix}${i + 1}`
}

export function normalizePackages(raw: unknown): EventPackage[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  return raw.slice(0, 20).map((r, i) => {
    const p = (r ?? {}) as Record<string, unknown>
    const unit: PackageUnit = p.unit === 'dia' || p.unit === 'noite' ? p.unit : 'pessoa'
    const capacity = toNumberOrNull(p.capacity)
    return {
      id: cleanId(p.id, i, 'p'),
      title: cleanText(p.title, 120),
      description: cleanText(p.description, 1000),
      price: Math.max(0, Math.round((toNumberOrNull(p.price) ?? 0) * 100) / 100),
      unit,
      // Por noite só faz sentido com hospedagem (as noites saem das datas da estadia).
      lodging: unit === 'noite' ? true : !!p.lodging,
      capacity: capacity != null && capacity > 0 ? Math.floor(capacity) : null,
    }
  }).filter(p => {
    if (!p.title || seen.has(p.id)) return false
    seen.add(p.id)
    return true
  })
}

export function normalizeAddons(raw: unknown): EventAddon[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  return raw.slice(0, 20).map((r, i) => {
    const a = (r ?? {}) as Record<string, unknown>
    return {
      id: cleanId(a.id, i, 'a'),
      title: cleanText(a.title, 120),
      description: cleanText(a.description, 500),
      price: Math.max(0, Math.round((toNumberOrNull(a.price) ?? 0) * 100) / 100),
    }
  }).filter(a => {
    if (!a.title || seen.has(a.id)) return false
    seen.add(a.id)
    return true
  })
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
    packages: normalizePackages(r.packages),
    adicionais: normalizeAddons(r.adicionais),
    waitlist: r.waitlist !== false,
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

export type EventPricePerson = { nome: string; data_nascimento?: string | null; vinculada?: boolean }

export type EventPriceLine = {
  nome: string
  age: number | null
  percent: number
  /** Valor inteiro por pessoa antes da faixa de idade. */
  base: number
  amount: number
  /** Com pacotes: o pacote escolhido, quantos dias/noites e os adicionais (já somados em amount). */
  pacote?: string
  unidades?: { tipo: 'dia' | 'noite'; n: number }
  adicionais?: { titulo: string; valor: number }[]
  /** Já tem inscrição própria (vinculada): não paga nesta. */
  vinculada?: true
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

  const lines: EventPriceLine[] = stay.people.map(person => {
    const age = ageOn(person.data_nascimento, pricing.eventStart)
    const percent = bandFor(age, pricing.ageBands).percent
    if (person.vinculada) return { nome: person.nome, age, percent, base: 0, amount: 0, vinculada: true }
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
  /** A pessoa já tinha inscrição própria no evento e foi vinculada a esta
   * família (achada por CPF + nascimento). Não paga de novo aqui e, no envio,
   * a inscrição dela entra no grupo em vez de criar outra. */
  vinculo?: EventMemberLink
}

export type EventMemberLink = {
  application_id: string
  /** A inscrição própria é com hospedagem (conta na acomodação da família). */
  hospedagem: boolean
  /** Com pacotes: o pacote escolhido na inscrição própria. */
  pacote_id?: string | null
  /** Só com hospedagem própria e filho/dependente: se vai se hospedar com a
   * família (true) ou continuar na acomodação da própria inscrição (false).
   * Cônjuge fica sempre com a família (exceção, a organização resolve). */
  junto?: boolean
}

/** Filho/dependente vinculado com hospedagem própria: precisa dizer se fica com a família. */
export function linkNeedsLodgingChoice(m: EventMember): boolean {
  return !!m.vinculo?.hospedagem && m.parentesco !== 'conjuge'
}

/** Vinculado que vai se hospedar separado (na acomodação da própria inscrição). */
export function linkLodgesSeparately(m: EventMember): boolean {
  return linkNeedsLodgingChoice(m) && m.vinculo?.junto === false
}

/** Entra no quarto da família? Familiar comum, sim; vinculado, só com
 * hospedagem própria e sem ter escolhido ficar separado. */
export function memberLodgesWithFamily(m: EventMember): boolean {
  if (!m.vinculo) return true
  return m.vinculo.hospedagem && !linkLodgesSeparately(m)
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
  membro?: {
    responsavel_application_id: string; responsavel_nome: string; parentesco: EventRelation
    /** Tinha inscrição própria e foi vinculada à família depois (paga e tem ingresso por conta própria). */
    vinculada?: {
      em: string; anterior_group_id: string | null; anterior_group_role: string | null
      /** Era do formulário antigo (sem `ev`): ao desvincular, o `ev` sai inteiro. */
      sem_ev?: boolean
      /** Tinha hospedagem própria: passou a ficar no quarto da família ou continua separada. */
      hospedagem?: 'familia' | 'separada'
    }
  }
  /** Pago pelo Pix automático (gateway) — sem comprovante. */
  pagamento?: { modo: 'automatico'; valor: number; pago_em: string; cobranca_id: string }
  /** Valor calculado no envio (o que a equipe confere no comprovante). */
  valor?: { total: number; lines: EventPriceLine[]; nights: number | null } | null
  /** Com pacotes: escolha de cada pessoa ('titular' = o responsável; senão a key do familiar). */
  escolhas?: Record<string, EventChoice>
  /** Com pacotes: quantas pessoas da inscrição se hospedam (contam na cota de quarto). */
  hospedes?: number
  /** Só na inscrição de FAMILIAR: o pacote dele (cópia legível da escolha no responsável). */
  pacote?: { id: string; titulo: string; dias?: string[]; adicionais?: string[]; hospedagem: boolean }
  /** A pessoa viu que a vaga dela acabou e aceitou entrar na lista de espera. */
  aceita_espera?: 'sim'
  /** Enviada na lista de espera: não ocupa vaga nem paga até a equipe oferecer a vaga. */
  lista_espera?: { desde: string } | null
  /** Quando a equipe ofereceu a vaga a quem estava na lista de espera. */
  vaga_oferecida_em?: string
}

export type EventChoice = { pacote: string; dias?: string[]; adicionais?: string[] }

/** Chave da escolha do responsável em ev.escolhas. */
export const TITULAR = 'titular'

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
    ...eventMembers(readEventData(formData)).map(m => ({ nome: m.nome, data_nascimento: m.data_nascimento, vinculada: !!m.vinculo })),
  ]
}

export function priceForFormData(
  config: EventFormConfig,
  pricing: EventPricingInput,
  formData: Record<string, unknown> | null | undefined,
): EventPrice {
  if (usesPackages(config)) return computePackagePrice(config, pricing, formData)
  const s4 = (formData?.s4 as Record<string, string> | undefined) ?? {}
  return computeEventPrice(pricing, {
    lodgingBlock: config.blocks.hospedagem,
    withLodging: readEventData(formData)?.hospedagem !== 'sem',
    arrival: s4.data_chegada,
    departure: s4.data_saida,
    people: eventPeople(formData),
  })
}

// ── Pacotes e adicionais ────────────────────────────────────────────────────

export function usesPackages(config: EventFormConfig): boolean {
  return config.packages.length > 0
}

/** A etapa "Pacote" só aparece quando há o que escolher: mais de um pacote, adicionais ou pacote por dia. */
export function packageStepNeeded(config: EventFormConfig): boolean {
  return config.packages.length > 1 || config.adicionais.length > 0 || config.packages.some(p => p.unit === 'dia')
}

/** Dias do evento (YYYY-MM-DD), do primeiro ao último, para os pacotes por dia. */
export function eventDays(start: string | null | undefined, end: string | null | undefined): string[] {
  if (!start) return []
  const days: string[] = []
  const [y, m, d] = start.slice(0, 10).split('-').map(Number)
  const last = (end || start).slice(0, 10)
  for (let i = 0; i < 62; i++) {
    const day = new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10)
    if (day > last) break
    days.push(day)
  }
  return days
}

export type EventPersonChoice = {
  key: string
  /** Inscrição própria vinculada: o pacote é o dela e não se escolhe aqui. */
  vinculada?: boolean
  /** Vinculada que se hospeda separado: não entra no quarto da família. */
  separada?: boolean
  nome: string
  data_nascimento?: string
  sexo?: string
  parentesco?: EventRelation
  choice: EventChoice | null
  pkg: EventPackage | null
}

/** Escolha de cada pessoa. Familiar sem escolha própria segue a do responsável;
 * com um pacote só (e nada a escolher), ele vale pra todos. */
export function personChoices(config: EventFormConfig, formData: Record<string, unknown> | null | undefined): EventPersonChoice[] {
  const s1 = (formData?.s1 as Record<string, string> | undefined) ?? {}
  const s5 = (formData?.s5 as Record<string, string> | undefined) ?? {}
  const ev = readEventData(formData)
  const escolhas = ev?.escolhas ?? {}
  const single = config.packages.length === 1 && !packageStepNeeded(config) ? config.packages[0] : null
  const resolve = (key: string) => {
    const candidate = escolhas[key] ?? (key !== TITULAR ? escolhas[TITULAR] : undefined) ?? (single ? { pacote: single.id } : null)
    const pkg = candidate ? config.packages.find(p => p.id === candidate.pacote) ?? null : null
    return { choice: pkg ? candidate : null, pkg }
  }
  return [
    { key: TITULAR, nome: s1.nome ?? '', data_nascimento: s5.data_nascimento, sexo: s5.sexo, ...resolve(TITULAR) },
    ...eventMembers(ev).map(m => {
      const base = { key: m.key, nome: m.nome, data_nascimento: m.data_nascimento, sexo: m.sexo, parentesco: m.parentesco }
      if (m.vinculo) {
        const pkg = config.packages.find(p => p.id === m.vinculo?.pacote_id) ?? null
        return { ...base, vinculada: true, ...(linkLodgesSeparately(m) ? { separada: true } : {}), choice: pkg ? { pacote: pkg.id } : null, pkg }
      }
      return { ...base, ...resolve(m.key) }
    }),
  ]
}

const round2 = (value: number) => Math.round(value * 100) / 100

function computePackagePrice(
  config: EventFormConfig,
  pricing: EventPricingInput,
  formData: Record<string, unknown> | null | undefined,
): EventPrice {
  const s4 = (formData?.s4 as Record<string, string> | undefined) ?? {}
  const stayNights = countNights(s4.data_chegada, s4.data_saida)
  let nights: number | null = null
  let missingDates = false
  const lines: EventPriceLine[] = personChoices(config, formData).map(person => {
    const age = ageOn(person.data_nascimento, pricing.eventStart)
    const percent = bandFor(age, pricing.ageBands).percent
    if (person.vinculada) return { nome: person.nome, age, percent, base: 0, amount: 0, vinculada: true, ...(person.pkg ? { pacote: person.pkg.title } : {}) }
    if (!person.pkg || !person.choice) return { nome: person.nome, age, percent, base: 0, amount: 0 }
    let units = 1
    if (person.pkg.unit === 'dia') units = (person.choice.dias ?? []).length
    if (person.pkg.unit === 'noite') {
      if (stayNights == null) { missingDates = true; units = 0 } else { units = stayNights; nights = stayNights }
    }
    const base = round2(person.pkg.price * units)
    const adicionais = (person.choice.adicionais ?? [])
      .map(id => config.adicionais.find(a => a.id === id))
      .filter((a): a is EventAddon => !!a)
      .map(a => ({ titulo: a.title, valor: a.price }))
    const amount = round2(base * percent / 100 + adicionais.reduce((sum, a) => sum + a.valor, 0))
    return {
      nome: person.nome, age, percent, base, amount,
      pacote: person.pkg.title,
      ...(person.pkg.unit !== 'pessoa' ? { unidades: { tipo: person.pkg.unit, n: units } } : {}),
      ...(adicionais.length ? { adicionais } : {}),
    }
  })
  const total = round2(lines.reduce((sum, l) => sum + l.amount, 0))
  return { lines, total, nights, capped: false, missingDates }
}

type LodgingCategory = 'masculina' | 'feminina' | 'casal' | 'familia'

/** Com pacotes: quem se hospeda (pacote com hospedagem) e em qual acomodação. */
export function packageLodging(config: EventFormConfig, formData: Record<string, unknown> | null | undefined): { hospedes: number; categoria: LodgingCategory | null } {
  const people = personChoices(config, formData)
  const lodgers = people.filter(p => p.pkg?.lodging && !p.separada)
  if (!lodgers.length) return { hospedes: 0, categoria: null }
  const bySex = (sexo?: string): LodgingCategory | null => sexo === 'M' ? 'masculina' : sexo === 'F' ? 'feminina' : null
  const titularLodges = lodgers[0].key === TITULAR
  const others = lodgers.filter(p => p.key !== TITULAR)
  let categoria: LodgingCategory | null
  if (titularLodges) {
    categoria = others.length === 0 ? bySex(lodgers[0].sexo)
      : others.length === 1 && others[0].parentesco === 'conjuge' ? 'casal' : 'familia'
  } else {
    categoria = lodgers.length === 1 ? bySex(lodgers[0].sexo) : 'familia'
  }
  return { hospedes: lodgers.length, categoria }
}

/** Recalcula o que é derivado da inscrição (total de pessoas, hospedagem e
 * acomodação) — o mesmo no formulário (cliente) e ao salvar (servidor). */
export function applyEventDerived(config: EventFormConfig, formData: Record<string, unknown>): Record<string, unknown> {
  const ev = { ...(readEventData(formData) ?? { v: 1 }) } as EventFormData
  const members = eventMembers(ev)
  ev.pessoas = 1 + members.length
  const s4 = { ...((formData.s4 as Record<string, string> | undefined) ?? {}) }
  let categoria: LodgingCategory | null
  if (usesPackages(config)) {
    // Escolhas de quem saiu da lista de familiares não valem mais.
    if (ev.escolhas) {
      const keys = new Set([TITULAR, ...members.map(m => m.key)])
      ev.escolhas = Object.fromEntries(Object.entries(ev.escolhas).filter(([k]) => keys.has(k)))
    }
    const lodging = packageLodging(config, { ...formData, ev })
    ev.hospedagem = lodging.hospedes > 0 ? 'com' : 'sem'
    ev.hospedes = lodging.hospedes
    categoria = lodging.categoria
  } else {
    const sexo = (formData.s5 as Record<string, string> | undefined)?.sexo
    // Vinculado cuja inscrição própria é sem hospedagem, ou que escolheu
    // ficar separado, não entra no quarto da família.
    const lodgers = members.filter(memberLodgesWithFamily)
    categoria = ev.hospedagem === 'com' ? eventLodgingCategory(sexo, lodgers) : null
    // Quem conta na cota de quarto (o responsável + quem fica com ele).
    if (ev.hospedagem === 'com') ev.hospedes = 1 + lodgers.length
    else delete ev.hospedes
  }
  if (categoria) s4.categoria_hospedagem = categoria
  else delete s4.categoria_hospedagem
  return { ...formData, ev, s4 }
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
