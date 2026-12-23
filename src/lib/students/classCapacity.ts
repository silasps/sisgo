import type { createAdminClient } from '@/lib/supabase/admin'
import { isDirectEnrollmentType } from '@/lib/schools'
import { linkLodgesSeparately, readEventData } from '@/lib/school/eventForm'

type Db = ReturnType<typeof createAdminClient>

type TurmaWindow = { registrations_open: boolean; registration_deadline: string | null }

// Prazo é uma data (sem hora) — inclusivo até o fim do dia informado, no
// horário de Brasília (o servidor roda em UTC: sem o fuso explícito, o prazo
// fechava às 21h). A coluna é timestamptz, então chega como
// "2027-02-14T00:00:00+00:00": só a parte da data interessa (sem o slice,
// `${deadline}T23:59:59` virava data inválida e o prazo nunca encerrava nada).
export function isDeadlinePassed(deadline: string | null): boolean {
  if (!deadline) return false
  return new Date(`${deadline.slice(0, 10)}T23:59:59-03:00`) < new Date()
}

export function isRegistrationOpen(turma: TurmaWindow): boolean {
  return turma.registrations_open && !isDeadlinePassed(turma.registration_deadline)
}

export type CategoriaVaga = 'homens' | 'mulheres' | 'casais' | 'familias'

// Valores do campo "Categoria de hospedagem" (form_data.s4.categoria_hospedagem),
// que aparece no formulário quando a turma de matrícula direta tem cota por
// categoria. Nele o casal se inscreve UMA vez (com o nome do cônjuge) e ocupa
// 2 vagas de pessoas. 'familia' só vem do formulário de evento (responsável
// com filhos/dependentes — ver eventLodgingCategory): ocupa 1 quarto de
// família (quota_familias) e tantas vagas de pessoas quanto ev.pessoas.
export type CategoriaHospedagem = 'masculina' | 'feminina' | 'casal' | 'familia'
export const CATEGORIAS_HOSPEDAGEM: CategoriaHospedagem[] = ['masculina', 'feminina', 'casal', 'familia']
const CATEGORIA_DA_HOSPEDAGEM: Record<CategoriaHospedagem, CategoriaVaga> = {
  masculina: 'homens',
  feminina: 'mulheres',
  casal: 'casais',
  familia: 'familias',
}

function explicitCategory(formData: Record<string, unknown> | null | undefined): CategoriaHospedagem | null {
  const value = (formData?.s4 as Record<string, string> | undefined)?.categoria_hospedagem
  return CATEGORIAS_HOSPEDAGEM.includes(value as CategoriaHospedagem) ? value as CategoriaHospedagem : null
}

// Formulário de evento (form_data.ev): a inscrição do familiar não conta de
// novo (já está no total da do responsável) e quem vem sem hospedagem não
// ocupa cota de quarto — só a vaga de pessoa.
function eventCategory(formData: Record<string, unknown> | null | undefined): CategoriaHospedagem | null | undefined {
  const ev = readEventData(formData)
  if (!ev) return undefined
  // Vinculada à família que escolheu se hospedar separado: continua
  // ocupando a vaga na acomodação da própria inscrição.
  if (ev.membro) return ev.membro.vinculada?.hospedagem === 'separada' ? explicitCategory(formData) : null
  if (ev.hospedagem !== 'com') return null
  return explicitCategory(formData)
}

// Classifica um candidato numa das 3 categorias de cota. Com o campo
// explícito de categoria de hospedagem, vale ele; sem (formulários de
// escola, inscrições antigas), deriva das respostas: form_data.s5.sexo/
// estado_civil + form_data.s7.tem_filhos, com "casal sem filhos" tendo
// prioridade sobre sexo.
export function classifyApplicationCategory(formData: Record<string, unknown> | null | undefined): CategoriaVaga | null {
  const fromEvent = eventCategory(formData)
  if (fromEvent !== undefined) return fromEvent ? CATEGORIA_DA_HOSPEDAGEM[fromEvent] : null
  const explicit = explicitCategory(formData)
  if (explicit) return CATEGORIA_DA_HOSPEDAGEM[explicit]
  const s5 = (formData?.s5 as Record<string, string> | undefined) ?? {}
  const s7 = (formData?.s7 as Record<string, string> | undefined) ?? {}
  if (s5.estado_civil === 'casado' && s7.tem_filhos === 'não') return 'casais'
  if (s5.sexo === 'M') return 'homens'
  if (s5.sexo === 'F') return 'mulheres'
  return null
}

// Quantas vagas de PESSOAS a inscrição ocupa: 2 pra casal inscrito pelo
// campo explícito (uma inscrição pelos dois); 1 nos demais — inclusive o
// casal derivado, em que cada cônjuge preenche uma inscrição separada.
export function applicationPeople(formData: Record<string, unknown> | null | undefined): number {
  const ev = readEventData(formData)
  if (ev) return ev.membro ? 0 : Math.max(1, ev.pessoas ?? 1)
  return explicitCategory(formData) === 'casal' ? 2 : 1
}

// Quantas pessoas contam na cota de QUARTO (homens/mulheres/casais). Com
// pacotes, só quem escolheu pacote com hospedagem (ev.hospedes); nos demais
// casos, todo mundo da inscrição.
function lodgingPeople(formData: Record<string, unknown> | null | undefined): number {
  const ev = readEventData(formData)
  if (ev?.membro?.vinculada?.hospedagem === 'separada') return 1
  if (ev && !ev.membro && typeof ev.hospedes === 'number') return ev.hospedes
  return applicationPeople(formData)
}

/** Inscrições próprias que esta inscrição de família está vinculando (ev.familia[].vinculo). */
export function linkedApplicationIds(formData: Record<string, unknown> | null | undefined): string[] {
  const ev = readEventData(formData)
  if (!ev || ev.modo !== 'familia') return []
  return (ev.familia ?? []).map(m => m.vinculo?.application_id).filter((id): id is string => !!id)
}

/** Vinculados desta família que se hospedam separado (continuam na acomodação da própria inscrição). */
function separatedLinkedApplicationIds(formData: Record<string, unknown> | null | undefined): string[] {
  const ev = readEventData(formData)
  if (!ev || ev.modo !== 'familia') return []
  return (ev.familia ?? []).filter(linkLodgesSeparately).map(m => m.vinculo!.application_id)
}

/** Inscrição de evento na lista de espera: não ocupa vaga até a equipe oferecer. */
export function isOnWaitlist(formData: Record<string, unknown> | null | undefined): boolean {
  return !!readEventData(formData)?.lista_espera
}

const NOME_CATEGORIA: Record<CategoriaVaga, string> = {
  homens: 'homens',
  mulheres: 'mulheres',
  casais: 'casais sem filhos',
  familias: 'famílias',
}

type ClassLimits = {
  max_students: number | null
  quota_homens: number | null
  quota_mulheres: number | null
  quota_casais: number | null
  /** Opcional nos selects antigos que não pedem a coluna (migration 189). */
  quota_familias?: number | null
}

export function hasCategoryQuota(turma: Pick<ClassLimits, 'quota_homens' | 'quota_mulheres' | 'quota_casais' | 'quota_familias'>): boolean {
  return turma.quota_homens != null || turma.quota_mulheres != null || turma.quota_casais != null || turma.quota_familias != null
}

// Limite da categoria na unidade que byCategory conta: pessoas pra homens/
// mulheres/casais (quota_casais é em número de casais), FAMÍLIAS pra
// familias (cada família ocupa 1 quarto, seja qual for o tamanho).
function categoryLimit(turma: ClassLimits, categoria: CategoriaVaga): number | null {
  if (categoria === 'homens') return turma.quota_homens
  if (categoria === 'mulheres') return turma.quota_mulheres
  if (categoria === 'familias') return turma.quota_familias ?? null
  return turma.quota_casais == null ? null : turma.quota_casais * 2
}

function categoryUnits(categoria: CategoriaVaga, people: number): number {
  return categoria === 'familias' ? 1 : people
}

export type Occupancy = { total: number; byCategory: Record<CategoriaVaga, number> }

function countOccupancy(formDatas: (Record<string, unknown> | null)[]): Occupancy {
  const occupancy: Occupancy = { total: 0, byCategory: { homens: 0, mulheres: 0, casais: 0, familias: 0 } }
  for (const fd of formDatas) {
    if (isOnWaitlist(fd)) continue
    occupancy.total += applicationPeople(fd)
    const categoria = classifyApplicationCategory(fd)
    if (categoria) occupancy.byCategory[categoria] += categoryUnits(categoria, lodgingPeople(fd))
  }
  return occupancy
}

// Vagas ocupadas por inscrições já ENVIADAS na turma (não só as aceitas) —
// na matrícula direta a vaga é de quem se inscreve primeiro, então a pessoa
// não pode descobrir só na aprovação que não havia mais lugar. Recusadas/
// excluídas (pré-inscrição descartada/excluída) e canceladas liberam a vaga.
export async function getSubmittedOccupancy(db: Db, classId: string, excludeApplicationId?: string | string[]): Promise<Occupancy> {
  const excluded = new Set(Array.isArray(excludeApplicationId) ? excludeApplicationId : excludeApplicationId ? [excludeApplicationId] : [])
  const { data } = await db
    .from('school_applications')
    .select('id, form_data, school_interest_forms(status)')
    .eq('class_id', classId)
    .in('status', ['enviado', 'em_analise', 'aprovado'])
  const rows = (data ?? []) as unknown as { id: string; form_data: Record<string, unknown> | null; school_interest_forms: { status: string } | null }[]
  return countOccupancy(rows
    .filter(r => !excluded.has(r.id))
    .filter(r => !['descartado', 'excluido'].includes(r.school_interest_forms?.status ?? ''))
    .map(r => r.form_data))
}

// Categorias sem vaga pra mais `people` pessoas — usado pra marcar
// "esgotado" no campo de categoria antes mesmo de a pessoa escolher.
export function fullCategories(turma: ClassLimits, occupancy: Occupancy): Record<CategoriaHospedagem, boolean> {
  const totalLeft = turma.max_students == null ? Infinity : turma.max_students - occupancy.total
  const isFull = (cat: CategoriaHospedagem) => {
    const categoria = CATEGORIA_DA_HOSPEDAGEM[cat]
    const people = cat === 'masculina' || cat === 'feminina' ? 1 : 2
    const limit = categoryLimit(turma, categoria)
    return people > totalLeft || (limit != null && occupancy.byCategory[categoria] + categoryUnits(categoria, people) > limit)
  }
  return { masculina: isFull('masculina'), feminina: isFull('feminina'), casal: isFull('casal'), familia: isFull('familia') }
}

// Checagem no ENVIO do formulário (e antes de anexar o comprovante, pra
// ninguém pagar por uma vaga que já acabou). Só vale pra matrícula direta
// (seminário/evento) — em escola com processo seletivo, o limite é aplicado
// na aprovação (checkClassCategoryQuota). Null = pode enviar.
export async function checkSubmissionCapacity(
  db: Db,
  app: { id: string; class_id: string | null; form_data: unknown },
): Promise<string | null> {
  return (await submissionCapacityIssue(db, app))?.message ?? null
}

/** Igual a checkSubmissionCapacity, dizendo se é vaga esgotada (`full`, cabe
 * lista de espera) ou dado faltando (categoria não escolhida). */
export async function submissionCapacityIssue(
  db: Db,
  app: { id: string; class_id: string | null; form_data: unknown },
): Promise<{ message: string; full: boolean } | null> {
  if (!app.class_id) return null
  const { data: turma } = await db
    .from('school_classes')
    .select('max_students, quota_homens, quota_mulheres, quota_casais, quota_familias, schools(school_type)')
    .eq('id', app.class_id)
    .maybeSingle()
  if (!turma) return null
  const schoolType = (turma.schools as unknown as { school_type: string | null } | null)?.school_type
  if (!isDirectEnrollmentType(schoolType)) return null

  const formData = (app.form_data as Record<string, unknown> | null) ?? null
  const withQuota = hasCategoryQuota(turma)
  // No formulário de evento a categoria é deduzida (eventLodgingCategory) e
  // só existe com hospedagem — day use e familiar não têm.
  const needsCategory = eventCategory(formData) === undefined || readEventData(formData)?.hospedagem === 'com'
  if (withQuota && needsCategory && !explicitCategory(formData)) {
    return { message: 'Escolha a categoria de hospedagem na seção de informações do evento antes de enviar.', full: false }
  }
  if (!withQuota && turma.max_students == null) return null

  // Quem já tinha inscrição própria e está sendo vinculado à família desta
  // passa a contar aqui (na família), então sai da conta das outras.
  const occupancy = await getSubmittedOccupancy(db, app.class_id, [app.id, ...linkedApplicationIds(formData)])
  // ...menos a vaga de quarto de quem fica separado: essa continua na
  // acomodação da inscrição própria (a vaga de pessoa a família já conta).
  const separatedIds = separatedLinkedApplicationIds(formData)
  if (separatedIds.length) {
    const { data: separated } = await db.from('school_applications').select('form_data').in('id', separatedIds)
    for (const row of (separated ?? []) as { form_data: Record<string, unknown> | null }[]) {
      const own = explicitCategory(row.form_data)
      if (own) occupancy.byCategory[CATEGORIA_DA_HOSPEDAGEM[own]] += 1
    }
  }
  const people = applicationPeople(formData)
  if (turma.max_students != null && occupancy.total + people > turma.max_students) {
    return { message: 'As vagas desta turma estão esgotadas.', full: true }
  }
  const categoria = classifyApplicationCategory(formData)
  if (withQuota && categoria) {
    const limit = categoryLimit(turma, categoria)
    if (limit != null && occupancy.byCategory[categoria] + categoryUnits(categoria, lodgingPeople(formData)) > limit) {
      return { message: `As vagas para "${NOME_CATEGORIA[categoria]}" estão esgotadas. Se houver vaga em outra categoria que se aplique a você, volte à seção de informações do evento e troque a categoria.`, full: true }
    }
  }
  return null
}

// Null = pode matricular (sem cota configurada pra essa categoria, ou
// candidato sem como classificar). Senão, mensagem pronta pra mostrar pro DH
// — o limite é ajustável a qualquer momento em Escolas > turma.
export async function checkClassCategoryQuota(
  db: Db,
  classId: string,
  candidateFormData: Record<string, unknown> | null,
): Promise<string | null> {
  const categoria = classifyApplicationCategory(candidateFormData)
  if (!categoria) return null

  const { data: turma } = await db
    .from('school_classes')
    .select('max_students, quota_homens, quota_mulheres, quota_casais, quota_familias')
    .eq('id', classId)
    .maybeSingle()
  if (!turma) return null

  const limiteEfetivo = categoryLimit(turma, categoria)
  if (limiteEfetivo == null) return null

  const { data: convertidas } = await db
    .from('school_interest_forms')
    .select('school_applications(form_data)')
    .eq('class_id', classId)
    .eq('status', 'convertido')

  const ocupadas = countOccupancy((convertidas ?? []).map(row => {
    const apps = (row as unknown as { school_applications: { form_data: Record<string, unknown> | null }[] | null }).school_applications
    return apps?.[0]?.form_data ?? null
  })).byCategory[categoria]

  if (ocupadas + categoryUnits(categoria, lodgingPeople(candidateFormData)) <= limiteEfetivo) return null

  const unidade = categoria === 'casais' ? `${turma.quota_casais} casais (${limiteEfetivo} pessoas)`
    : categoria === 'familias' ? `${limiteEfetivo} famílias`
    : `${limiteEfetivo} pessoas`
  return `Vagas esgotadas para "${NOME_CATEGORIA[categoria]}" nessa turma — limite de ${unidade} já atingido. Pra matricular mesmo assim, aumente o limite em Configurações da turma.`
}
