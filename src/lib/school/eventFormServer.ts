import type { createAdminClient } from '@/lib/supabase/admin'
import { eventReceiving } from '@/lib/finance/receiving'
import { resolveFormConfig, type FormConfig, type PixInfo } from './formConfig'
import { personChoices, readEventData, resolveEventFormConfig, type EventFormConfig, type EventPricingInput } from './eventForm'

type Db = ReturnType<typeof createAdminClient>

export type EventFormContext = {
  school: { id: string; name: string; school_type: string | null; contact_email: string | null; contact_phone: string | null; form_config: FormConfig | null }
  turma: {
    id: string; name: string; form_config: FormConfig | null
    daily_rate: number | null; base_cost: number | null
    starts_at: string | null; ends_at: string | null; location: string | null
  } | null
  /** Null = o evento não usa o formulário por blocos (formulário de escola). */
  config: EventFormConfig | null
  pricing: EventPricingInput
  paymentInfo: string | null
  pix: PixInfo | null
}

// Tudo que o formulário de evento precisa da escola/turma: config dos blocos,
// preço (diária, pacote, day use, faixas de idade) e dados de pagamento.
export async function loadEventFormContext(sb: Db, schoolId: string, classId: string | null): Promise<EventFormContext | null> {
  const [{ data: school }, { data: turma }] = await Promise.all([
    sb.from('schools').select('id, organization_id, name, school_type, contact_email, contact_phone, form_config').eq('id', schoolId).maybeSingle(),
    classId
      ? sb.from('school_classes').select('id, name, form_config, daily_rate, base_cost, starts_at, ends_at, location').eq('id', classId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  if (!school) return null
  const schoolRow = school as unknown as EventFormContext['school']
  const turmaRow = (turma as unknown as EventFormContext['turma']) ?? null
  const config = schoolRow.school_type === 'evento' ? resolveEventFormConfig(schoolRow.form_config, turmaRow?.form_config) : null
  const { paymentInfo, pix: formPix } = resolveFormConfig(schoolRow.form_config, turmaRow?.form_config)
  // Conta de quem recebe (lib/finance/receiving.ts) vence a chave digitada no formulário do evento.
  const pix = config ? (await eventReceiving(sb, school.organization_id as string, schoolId)).pix ?? formPix : formPix
  return {
    school: schoolRow,
    turma: turmaRow,
    config,
    pricing: {
      dailyRate: turmaRow?.daily_rate == null ? null : Number(turmaRow.daily_rate),
      packagePrice: turmaRow?.base_cost == null ? null : Number(turmaRow.base_cost),
      dayUsePrice: config?.day_use_price ?? null,
      ageBands: config?.age_bands ?? [],
      eventStart: turmaRow?.starts_at ?? null,
    },
    paymentInfo,
    pix,
  }
}

function normalizeName(value: string | undefined): string {
  return (value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

export type DuplicateCheckPerson = {
  nome: string; cpf?: string | null; email?: string | null; data_nascimento?: string | null
  /** Familiar já vinculado a esta inscrição própria — não conta como duplicado dela. */
  linked_application_id?: string | null
}

/** Inscrição própria que dá pra vincular como familiar (bateu CPF + nascimento). */
export type LinkCandidate = {
  application_id: string
  nome: string
  data_nascimento: string
  sexo: 'M' | 'F' | ''
  hospedagem: boolean
  pacote_id: string | null
}

export type DuplicateConflict = { index: number; nome: string; por: string; link?: LinkCandidate }

type DupRow = {
  id: string; group_id: string | null; status: string
  form_data: Record<string, unknown> | null
  school_interest_forms: { status: string } | null
}

/** Dá pra vincular como familiar de outra inscrição: inscrição própria
 * sozinha (sem família), fora da lista de espera. Vale também a do formulário
 * antigo de 16 seções — menos a de casal, que já conta as duas pessoas. */
export function isLinkableApplication(row: { group_id: string | null; form_data: Record<string, unknown> | null }): boolean {
  const ev = readEventData(row.form_data)
  const s4 = (row.form_data?.s4 as Record<string, string> | undefined) ?? {}
  if (!ev && s4.categoria_hospedagem === 'casal') return false
  return !row.group_id && !ev?.membro && !ev?.lista_espera
}

export function linkCandidateFrom(row: { id: string; form_data: Record<string, unknown> | null }, config: EventFormConfig | null): LinkCandidate {
  const fd = row.form_data ?? {}
  const s1 = (fd.s1 as Record<string, string> | undefined) ?? {}
  const s5 = (fd.s5 as Record<string, string> | undefined) ?? {}
  const ev = readEventData(fd)
  const own = config ? personChoices(config, fd)[0] : null
  return {
    application_id: row.id,
    nome: s1.nome ?? '',
    data_nascimento: (s5.data_nascimento ?? '').slice(0, 10),
    sexo: s5.sexo === 'M' || s5.sexo === 'F' ? s5.sexo : '',
    // Formulário antigo (sem ev): tem hospedagem se informou acomodação ou datas.
    hospedagem: own?.pkg ? own.pkg.lodging : ev ? ev.hospedagem === 'com'
      : !!((fd.s4 as Record<string, string> | undefined)?.categoria_hospedagem || (fd.s4 as Record<string, string> | undefined)?.data_chegada),
    pacote_id: own?.pkg?.id ?? null,
  }
}

// Pessoas que já estão inscritas na MESMA turma (inscrição enviada e não
// recusada/excluída) — evita a família inscrita duas vezes (o responsável e
// o cônjuge cada um fazendo uma). Bate por CPF, ou por nome + nascimento/
// e-mail (filho não tem CPF nem e-mail, cônjuge às vezes divide o e-mail).
// Com `forFamily`, quem bate CPF + nascimento com uma inscrição própria
// sozinha volta com `link`: o formulário oferece vincular em vez de bloquear.
export async function findEventDuplicates(
  sb: Db,
  params: { classId: string; excludeApplicationId: string; people: DuplicateCheckPerson[]; forFamily?: boolean; config?: EventFormConfig | null },
): Promise<DuplicateConflict[]> {
  const { data } = await sb
    .from('school_applications')
    .select('id, group_id, status, form_data, school_interest_forms(status)')
    .eq('class_id', params.classId)
    .in('status', ['enviado', 'em_analise', 'aprovado'])
    .neq('id', params.excludeApplicationId)
  const rows = ((data ?? []) as unknown as DupRow[])
    .filter(r => !['descartado', 'excluido'].includes(r.school_interest_forms?.status ?? ''))
    .map(r => {
      const fd = r.form_data ?? {}
      const s1 = (fd.s1 as Record<string, string> | undefined) ?? {}
      const s5 = (fd.s5 as Record<string, string> | undefined) ?? {}
      const ev = fd.ev as { membro?: { responsavel_nome?: string } } | undefined
      return {
        row: r,
        nome: normalizeName(s1.nome),
        cpf: (s5.cpf ?? '').replace(/\D/g, ''),
        email: (s5.email ?? '').trim().toLowerCase(),
        nascimento: (s5.data_nascimento ?? '').slice(0, 10),
        por: ev?.membro?.responsavel_nome || s1.nome || '—',
      }
    })

  const conflicts: DuplicateConflict[] = []
  params.people.forEach((person, index) => {
    const nome = normalizeName(person.nome)
    const cpf = (person.cpf ?? '').replace(/\D/g, '')
    const email = (person.email ?? '').trim().toLowerCase()
    const nascimento = (person.data_nascimento ?? '').slice(0, 10)
    if (!nome && !cpf) return
    const matches = rows.filter(r =>
      (cpf.length === 11 && r.cpf === cpf)
      || (!!nome && r.nome === nome && ((!!nascimento && r.nascimento === nascimento) || (!!email && r.email === email))))
    // Vinculada à família: se a inscrição própria dela está entre as que
    // batem, não é duplicidade, mesmo que exista outra inscrição com os
    // mesmos dados (ex.: a pessoa se inscreveu duas vezes sozinha).
    if (person.linked_application_id && matches.some(r => r.row.id === person.linked_application_id)) return
    const match = matches[0]
    if (!match) return
    const canLink = !!params.forFamily && cpf.length === 11 && match.cpf === cpf && !!nascimento && match.nascimento === nascimento
      && isLinkableApplication(match.row)
    conflicts.push({ index, nome: person.nome, por: match.por, ...(canLink ? { link: linkCandidateFrom(match.row, params.config ?? null) } : {}) })
  })
  return conflicts
}

// ── Vagas por pacote ────────────────────────────────────────────────────────

/** Pessoas por pacote nas inscrições já enviadas da turma (fora lista de espera, recusadas e excluídas). */
export async function packageUsage(db: Db, classId: string, config: EventFormConfig, excludeApplicationId?: string): Promise<Record<string, number>> {
  const usage: Record<string, number> = {}
  if (!config.packages.some(p => p.capacity != null)) return usage
  const { data } = await db.from('school_applications')
    .select('id, form_data, school_interest_forms(status)')
    .eq('class_id', classId)
    .in('status', ['enviado', 'em_analise', 'aprovado'])
  const rows = (data ?? []) as unknown as { id: string; form_data: Record<string, unknown> | null; school_interest_forms: { status: string } | null }[]
  for (const row of rows) {
    if (row.id === excludeApplicationId) continue
    if (['descartado', 'excluido'].includes(row.school_interest_forms?.status ?? '')) continue
    const ev = readEventData(row.form_data)
    if (!ev || ev.membro || ev.lista_espera) continue
    for (const person of personChoices(config, row.form_data)) {
      if (person.pkg) usage[person.pkg.id] = (usage[person.pkg.id] ?? 0) + 1
    }
  }
  return usage
}

/** Pacotes sem vaga pra mais uma pessoa — a etapa "Pacote" marca como esgotado. */
export function packagesFull(config: EventFormConfig, usage: Record<string, number>): Record<string, boolean> {
  return Object.fromEntries(config.packages.map(p => [p.id, p.capacity != null && (usage[p.id] ?? 0) >= p.capacity]))
}

/** Algum pacote escolhido nesta inscrição passaria do limite? Devolve o título dele. */
export function packageOverLimit(config: EventFormConfig, usage: Record<string, number>, formData: Record<string, unknown> | null): string | null {
  const wanted: Record<string, number> = {}
  for (const person of personChoices(config, formData)) {
    // Vinculado já ocupa a vaga do pacote pela inscrição própria.
    if (person.pkg && !person.vinculada) wanted[person.pkg.id] = (wanted[person.pkg.id] ?? 0) + 1
  }
  for (const pkg of config.packages) {
    if (pkg.capacity != null && wanted[pkg.id] && (usage[pkg.id] ?? 0) + wanted[pkg.id] > pkg.capacity) return pkg.title
  }
  return null
}

/** Vaga para esta inscrição (turma, categoria de quarto e pacotes). `full` =
 * esgotou (a pessoa pode ir pra lista de espera, se o evento permitir). */
export async function eventCapacityIssue(
  db: Db,
  app: { id: string; class_id: string | null; form_data: unknown },
  config: EventFormConfig,
): Promise<{ message: string; full: boolean } | null> {
  const { submissionCapacityIssue } = await import('@/lib/students/classCapacity')
  const issue = await submissionCapacityIssue(db, app)
  if (issue) return issue
  if (!app.class_id || !config.packages.some(p => p.capacity != null)) return null
  const usage = await packageUsage(db, app.class_id, config, app.id)
  const over = packageOverLimit(config, usage, (app.form_data as Record<string, unknown> | null) ?? null)
  return over ? { message: `As vagas do pacote "${over}" estão esgotadas.`, full: true } : null
}
