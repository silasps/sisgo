import type { SupabaseClient } from '@supabase/supabase-js'

// Pedidos de hospedagem que vieram de inscrições, para a hospitalidade ver em
// Inscrições só o que depende dela: nome, unidade e datas. Nada do processo
// seletivo (contato, recomendações, antecedentes) passa por aqui.

export type HospedagemInscricao = {
  requestId: string
  nome: string
  tipo: 'Obreiro' | 'Aluno'
  unidade: string | null
  chegada: string | null
  saida: string | null
  criadoEm: string
  status: string
}

export const isLodgingOpen = (status: string) => status === 'pendente' || status === 'em_analise'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getHospedagemInscricoes(db: SupabaseClient<any, any, any>, orgId: string): Promise<HospedagemInscricao[]> {
  type Unit = { name: string } | null
  const { data, error } = await db.from('service_requests')
    .select('id, subject, request_type, status, created_at, requested_arrival_date, requested_departure_date, staff_application_id, school_application_id')
    .eq('organization_id', orgId).in('request_type', ['hospedagem_obreiro', 'hospedagem_aluno'])
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Array<{
    id: string; subject: string | null; request_type: string; status: string; created_at: string
    requested_arrival_date: string | null; requested_departure_date: string | null
    staff_application_id: string | null; school_application_id: string | null
  }>
  const ids = (key: 'staff_application_id' | 'school_application_id') => [...new Set(rows.map(r => r[key]).filter((v): v is string => !!v))]
  const [staffIds, schoolIds] = [ids('staff_application_id'), ids('school_application_id')]
  const [staff, school] = await Promise.all([
    staffIds.length ? db.from('staff_applications').select('id, people(full_name), ministries(name), schools(name)').in('id', staffIds) : { data: [], error: null },
    schoolIds.length ? db.from('school_applications').select('id, school_interest_forms(full_name), schools(name)').in('id', schoolIds) : { data: [], error: null },
  ])
  if (staff.error || school.error) throw new Error((staff.error ?? school.error)!.message)
  const info = new Map<string, { nome: string | null; unidade: string | null }>()
  for (const a of (staff.data ?? []) as unknown as Array<{ id: string; people: { full_name: string } | null; ministries: Unit; schools: Unit }>) {
    info.set(a.id, { nome: a.people?.full_name ?? null, unidade: a.ministries?.name ?? a.schools?.name ?? null })
  }
  for (const a of (school.data ?? []) as unknown as Array<{ id: string; school_interest_forms: { full_name: string } | null; schools: Unit }>) {
    info.set(a.id, { nome: a.school_interest_forms?.full_name ?? null, unidade: a.schools?.name ?? null })
  }
  return rows.map(r => {
    const i = info.get(r.staff_application_id ?? r.school_application_id ?? '')
    return {
      requestId: r.id, nome: i?.nome ?? r.subject ?? '—', tipo: r.request_type === 'hospedagem_aluno' ? 'Aluno' : 'Obreiro',
      unidade: i?.unidade ?? null, chegada: r.requested_arrival_date, saida: r.requested_departure_date,
      criadoEm: r.created_at, status: r.status,
    }
  })
}
