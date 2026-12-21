import type { createAdminClient } from '@/lib/supabase/admin'
import { resolveFormConfig, type FormConfig, type PixInfo } from './formConfig'
import { resolveEventFormConfig, type EventFormConfig, type EventPricingInput } from './eventForm'

type Db = ReturnType<typeof createAdminClient>

export type EventFormContext = {
  school: { id: string; name: string; school_type: string | null; contact_email: string | null; form_config: FormConfig | null }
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
    sb.from('schools').select('id, name, school_type, contact_email, form_config').eq('id', schoolId).maybeSingle(),
    classId
      ? sb.from('school_classes').select('id, name, form_config, daily_rate, base_cost, starts_at, ends_at, location').eq('id', classId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  if (!school) return null
  const schoolRow = school as unknown as EventFormContext['school']
  const turmaRow = (turma as unknown as EventFormContext['turma']) ?? null
  const config = schoolRow.school_type === 'evento' ? resolveEventFormConfig(schoolRow.form_config, turmaRow?.form_config) : null
  const { paymentInfo, pix } = resolveFormConfig(schoolRow.form_config, turmaRow?.form_config)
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

export type DuplicateCheckPerson = { nome: string; cpf?: string | null; email?: string | null; data_nascimento?: string | null }
export type DuplicateConflict = { index: number; nome: string; por: string }

// Pessoas que já estão inscritas na MESMA turma (inscrição enviada e não
// recusada/excluída) — evita a família inscrita duas vezes (o responsável e
// o cônjuge cada um fazendo uma). Bate por CPF, ou por nome + nascimento/
// e-mail (filho não tem CPF nem e-mail, cônjuge às vezes divide o e-mail).
export async function findEventDuplicates(
  sb: Db,
  params: { classId: string; excludeApplicationId: string; people: DuplicateCheckPerson[] },
): Promise<DuplicateConflict[]> {
  const { data } = await sb
    .from('school_applications')
    .select('id, form_data, school_interest_forms(status)')
    .eq('class_id', params.classId)
    .in('status', ['enviado', 'em_analise', 'aprovado'])
    .neq('id', params.excludeApplicationId)
  const rows = ((data ?? []) as unknown as { id: string; form_data: Record<string, unknown> | null; school_interest_forms: { status: string } | null }[])
    .filter(r => !['descartado', 'excluido'].includes(r.school_interest_forms?.status ?? ''))
    .map(r => {
      const fd = r.form_data ?? {}
      const s1 = (fd.s1 as Record<string, string> | undefined) ?? {}
      const s5 = (fd.s5 as Record<string, string> | undefined) ?? {}
      const ev = fd.ev as { membro?: { responsavel_nome?: string } } | undefined
      return {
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
    const match = rows.find(r =>
      (cpf.length === 11 && r.cpf === cpf)
      || (!!nome && r.nome === nome && ((!!nascimento && r.nascimento === nascimento) || (!!email && r.email === email))))
    if (match) conflicts.push({ index, nome: person.nome, por: match.por })
  })
  return conflicts
}
