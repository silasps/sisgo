import type { createAdminClient } from '@/lib/supabase/admin'
import { audienceForSchoolType, type DocAudience } from './catalog'
import { validVersionIds } from './pending'

// "Assinaram X de Y": quem tem cadastro ativo hoje e o que já respondeu.

type Db = ReturnType<typeof createAdminClient>
export type AudiencePerson = { personId: string; name: string; audiences: DocAudience[] }

const PAGE = 1000

/** O PostgREST devolve no máximo 1000 linhas por consulta. */
async function fetchAll<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

export async function getAudiencePeople(db: Db, organizationId: string): Promise<AudiencePerson[]> {
  const today = new Date().toISOString().slice(0, 10)
  type StudentRow = { person_id: string; people: { full_name: string } | null; school_classes: { ends_at: string | null; schools: { school_type: string | null } } }
  const [staff, students] = await Promise.all([
    fetchAll<{ person_id: string; people: { full_name: string } | null }>((a, b) => db.from('staff_profiles')
      .select('person_id, people(full_name)').eq('organization_id', organizationId).eq('active', true).order('id').range(a, b)),
    fetchAll<StudentRow>((a, b) => db.from('class_students')
      .select('person_id, people(full_name), school_classes!inner(ends_at, schools!inner(organization_id, school_type))')
      .eq('status', 'ativo').eq('school_classes.schools.organization_id', organizationId).order('id').range(a, b)),
  ])
  const byId = new Map<string, AudiencePerson>()
  const add = (personId: string, name: string | undefined, audience: DocAudience) => {
    const p = byId.get(personId) ?? { personId, name: name ?? '—', audiences: [] }
    if (!p.audiences.includes(audience)) p.audiences.push(audience)
    byId.set(personId, p)
  }
  for (const r of staff) add(r.person_id, r.people?.full_name, 'obreiro')
  for (const r of students) {
    const c = r.school_classes
    const audience = audienceForSchoolType(c.schools.school_type)
    if (audience && !(c.ends_at && c.ends_at.slice(0, 10) < today)) add(r.person_id, r.people?.full_name, audience)
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export type SignatureRow = {
  id: string; document_id: string; version_id: string; person_id: string | null; status: string
  signer_name: string | null; conversation_note: string | null; signed_at: string
  staff_application_id: string | null; school_application_id: string | null
}

export function getOrgSignatures(db: Db, organizationId: string, documentId?: string): Promise<SignatureRow[]> {
  return fetchAll<SignatureRow>((a, b) => {
    const q = db.from('org_document_signatures')
      .select('id, document_id, version_id, person_id, status, signer_name, conversation_note, signed_at, staff_application_id, school_application_id')
      .eq('organization_id', organizationId)
    return (documentId ? q.eq('document_id', documentId) : q).order('signed_at', { ascending: false }).order('id').range(a, b)
  })
}

export type Coverage = { total: number; signed: number; missing: AudiencePerson[] }

export function computeCoverage(
  audience: DocAudience[],
  versions: { id: string; version: number; requires_resign: boolean }[],
  people: AudiencePerson[],
  signatures: SignatureRow[],
): Coverage {
  const valid = validVersionIds(versions)
  const done = new Set(signatures.filter(s => s.status === 'assinado' && valid.has(s.version_id)).map(s => s.person_id))
  const target = people.filter(p => p.audiences.some(a => audience.includes(a)))
  const missing = target.filter(p => !done.has(p.personId))
  return { total: target.length, signed: target.length - missing.length, missing }
}
