import type { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { getStudentPersonIds } from '@/lib/school-scope'
import { isMinorByBirthDate } from '@/lib/staff/obreiroPendencias'
import { audienceForSchoolType } from './catalog'
import { getPersonAudiences, type DocSubject } from './pending'

type Db = ReturnType<typeof createAdminClient>

/** De onde a pessoa está assinando: link da inscrição ou conta logada. */
export type DocSource =
  | { tipo: 'obreiro' | 'aluno'; slug: string; token: string }
  | { tipo: 'conta'; slug: string }

export type ResolvedSubject = DocSubject & {
  /** Pessoa a quem a assinatura fica ligada (nula na inscrição que ainda não virou cadastro). */
  personId: string | null
  userId: string | null
  /** CPF que ela mesma já informou, para conferir com o da assinatura. */
  knownCpf: string | null
  isMinor: boolean
}

const CLOSED = ['reprovado', 'cancelado', 'excluido']
const digits = (v: unknown) => typeof v === 'string' ? v.replace(/\D/g, '') : ''
const cpfOf = (v: unknown) => { const d = digits(v); return d.length === 11 ? d : null }

export async function getAccountPersonIds(db: Db, organizationId: string, userId: string, email: string | null): Promise<string[]> {
  const [{ data: staff }, studentIds] = await Promise.all([
    db.from('staff_profiles').select('person_id').eq('organization_id', organizationId).eq('user_id', userId),
    getStudentPersonIds(db, organizationId, userId, email),
  ])
  return [...new Set([...((staff ?? []) as { person_id: string }[]).map(s => s.person_id), ...studentIds])]
}

export async function resolveDocSubject(db: Db, source: DocSource): Promise<ResolvedSubject | null> {
  const { data: org } = await db.from('organizations').select('id, active').eq('slug', source.slug).maybeSingle()
  if (!org?.active) return null

  if (source.tipo === 'conta') {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return null
    const personIds = await getAccountPersonIds(db, org.id, user.id, user.email ?? null)
    if (personIds.length === 0) return null
    const [audiences, { data: person }, { data: docs }] = await Promise.all([
      getPersonAudiences(db, org.id, personIds),
      db.from('people').select('birth_date').eq('id', personIds[0]).maybeSingle(),
      db.from('person_documents').select('number').in('person_id', personIds).eq('type', 'cpf'),
    ])
    return {
      organizationId: org.id, audiences, personIds, personId: personIds[0], userId: user.id,
      knownCpf: ((docs ?? []) as { number: string }[]).map(d => cpfOf(d.number)).find(Boolean) ?? null,
      isMinor: isMinorByBirthDate(person?.birth_date),
    }
  }

  if (!source.token) return null
  if (source.tipo === 'obreiro') {
    const { data: app } = await db.from('staff_applications')
      .select('id, status, person_id, form_data, token_expires_at').eq('token', source.token).eq('organization_id', org.id).maybeSingle()
    if (!app || CLOSED.includes(app.status) || new Date(app.token_expires_at) < new Date()) return null
    const s2 = (app.form_data as Record<string, Record<string, unknown>> | null)?.s2
    return {
      organizationId: org.id, audiences: ['obreiro'], personIds: [app.person_id], personId: app.person_id ?? null,
      staffApplicationId: app.id, userId: null,
      knownCpf: cpfOf(s2?.cpf), isMinor: isMinorByBirthDate(s2?.data_nascimento as string | undefined),
    }
  }

  const { data: app } = await db.from('school_applications')
    .select('id, status, person_id, form_data, token_expires_at, schools(school_type), school_interest_forms(person_id)')
    .eq('token', source.token).eq('organization_id', org.id).maybeSingle()
  if (!app || CLOSED.includes(app.status) || new Date(app.token_expires_at) < new Date()) return null
  const audience = audienceForSchoolType((app.schools as unknown as { school_type: string | null } | null)?.school_type)
  if (!audience) return null
  const personId = app.person_id ?? (app.school_interest_forms as unknown as { person_id: string | null } | null)?.person_id ?? null
  const s5 = (app.form_data as Record<string, Record<string, unknown>> | null)?.s5
  return {
    organizationId: org.id, audiences: [audience], personIds: [personId], personId,
    schoolApplicationId: app.id, userId: null,
    knownCpf: cpfOf(s5?.cpf), isMinor: isMinorByBirthDate(s5?.data_nascimento as string | undefined),
  }
}

/** A inscrição de curso curto só ganha cadastro ao ser enviada: liga as assinaturas à pessoa. */
export async function linkSchoolSignaturesToPerson(db: Db, schoolApplicationId: string, personId: string) {
  await db.from('org_document_signatures').update({ person_id: personId })
    .eq('school_application_id', schoolApplicationId).is('person_id', null)
}
