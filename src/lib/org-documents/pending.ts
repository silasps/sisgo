import type { SupabaseClient } from '@supabase/supabase-js'
import {
  audienceForSchoolType, normalizeDeclarations, normalizeSections,
  type DocAudience, type DocFormat, type DocSection, type DocStatus,
} from './catalog'

// Única regra de "o que esta pessoa precisa assinar" — formulários, aviso ao
// entrar, Meus documentos, tela da inscrição e cadastro usam daqui.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>

/** De quem estamos falando: a pessoa e/ou a inscrição dela. */
export type DocSubject = {
  organizationId: string
  audiences: DocAudience[]
  personIds?: (string | null | undefined)[]
  staffApplicationId?: string | null
  schoolApplicationId?: string | null
}

export type SubjectDocument = {
  id: string
  kind: string
  title: string
  summary: string | null
  requiresSignature: boolean
  versionId: string
  version: number
  format: DocFormat
  sections: DocSection[]
  declarations: string[]
  contentHash: string | null
  status: DocStatus
  signatureId: string | null
  signedAt: string | null
  /** Versão que a pessoa assinou (pode ser anterior, se a nova não pediu outra assinatura). */
  signedVersion: number | null
  conversationNote: string | null
}

type DocRow = {
  id: string; kind: string; title: string; summary: string | null; audience: DocAudience[]
  requires_signature: boolean; current_version_id: string | null
}
type VersionRow = {
  id: string; document_id: string; version: number; format: DocFormat; sections: unknown
  declarations: unknown; content_hash: string | null; requires_resign: boolean
}
type SignatureRow = {
  id: string; document_id: string; version_id: string; status: string; signed_at: string; conversation_note: string | null
}

/**
 * Versões cuja assinatura ainda vale: a atual e as anteriores, até a última
 * que pediu nova assinatura.
 */
export function validVersionIds(versions: { id: string; version: number; requires_resign: boolean }[]): Set<string> {
  const out = new Set<string>()
  for (const v of [...versions].sort((a, b) => b.version - a.version)) {
    out.add(v.id)
    if (v.requires_resign) break
  }
  return out
}

const UUID_RE = /^[0-9a-f-]{36}$/i

export async function getSubjectDocuments(db: Db, subject: DocSubject): Promise<SubjectDocument[]> {
  if (subject.audiences.length === 0) return []
  const links = [
    ...(subject.personIds ?? []).map(id => ['person_id', id]),
    ['staff_application_id', subject.staffApplicationId],
    ['school_application_id', subject.schoolApplicationId],
  ].filter((l): l is [string, string] => !!l[1] && UUID_RE.test(l[1]))

  const [{ data: docs, error: docsError }, { data: signatures, error: sigError }] = await Promise.all([
    db.from('org_documents')
      .select('id, kind, title, summary, audience, requires_signature, current_version_id')
      .eq('organization_id', subject.organizationId)
      .is('archived_at', null)
      .not('current_version_id', 'is', null)
      .overlaps('audience', subject.audiences)
      .order('position').order('created_at'),
    links.length
      ? db.from('org_document_signatures')
        .select('id, document_id, version_id, status, signed_at, conversation_note')
        .eq('organization_id', subject.organizationId)
        .or(links.map(([col, id]) => `${col}.eq.${id}`).join(','))
        .order('signed_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ])
  if (docsError || sigError) throw new Error((docsError ?? sigError)!.message)
  const docRows = (docs ?? []) as DocRow[]
  if (docRows.length === 0) return []

  const { data: versions, error } = await db.from('org_document_versions')
    .select('id, document_id, version, format, sections, declarations, content_hash, requires_resign')
    .in('document_id', docRows.map(d => d.id))
    .eq('status', 'publicado')
  if (error) throw new Error(error.message)
  const versionRows = (versions ?? []) as VersionRow[]
  const sigRows = (signatures ?? []) as SignatureRow[]

  return docRows.flatMap(doc => {
    const docVersions = versionRows.filter(v => v.document_id === doc.id)
    const current = docVersions.find(v => v.id === doc.current_version_id)
    if (!current) return []
    const valid = validVersionIds(docVersions)
    const mine = sigRows.filter(s => valid.has(s.version_id))
    const signed = mine.find(s => s.status === 'assinado')
    const talk = mine.find(s => s.status === 'conversa_solicitada')
    const hit = signed ?? talk
    return [{
      id: doc.id, kind: doc.kind, title: doc.title, summary: doc.summary,
      requiresSignature: doc.requires_signature,
      versionId: current.id, version: current.version, format: current.format,
      sections: normalizeSections(current.sections),
      declarations: normalizeDeclarations(current.declarations),
      contentHash: current.content_hash,
      status: (signed ? 'assinado' : talk ? 'conversa' : 'pendente') as DocStatus,
      signatureId: signed?.id ?? null,
      signedAt: hit?.signed_at ?? null,
      signedVersion: signed ? docVersions.find(v => v.id === signed.version_id)?.version ?? null : null,
      conversationNote: signed ? null : talk?.conversation_note ?? null,
    }]
  })
}

/** Só os que pedem assinatura. */
export async function getRequiredDocuments(db: Db, subject: DocSubject) {
  return (await getSubjectDocuments(db, subject)).filter(d => d.requiresSignature)
}

/** Pedido de conversa é só do DH e da direção: para os outros, aparece como falta assinar. */
export function hideConversations(docs: SubjectDocument[]): SubjectDocument[] {
  return docs.map(d => d.status === 'conversa' ? { ...d, status: 'pendente', conversationNote: null } : d)
}

/** Públicos em que a pessoa se encaixa hoje (obreiro ativo e/ou aluno em turma em andamento). */
/** "Visualizar como": o que uma pessoa daquele papel recebe para ler e assinar. */
export async function getPreviewAudiences(db: Db, preview: { role: string; schoolId: string | null }): Promise<DocAudience[]> {
  if (preview.role === 'associado') return []
  if (preview.role !== 'aluno') return ['obreiro']
  if (!preview.schoolId) return ['aluno_escola']
  const { data } = await db.from('schools').select('school_type').eq('id', preview.schoolId).maybeSingle()
  const audience = audienceForSchoolType(data?.school_type)
  return audience ? [audience] : []
}

export async function getPersonAudiences(db: Db, organizationId: string, personIds: string[]): Promise<DocAudience[]> {
  if (personIds.length === 0) return []
  const today = new Date().toISOString().slice(0, 10)
  const [{ data: staff }, { data: students }] = await Promise.all([
    db.from('staff_profiles').select('id').eq('organization_id', organizationId).in('person_id', personIds).eq('active', true).limit(1),
    db.from('class_students')
      .select('school_classes!inner(ends_at, schools!inner(organization_id, school_type))')
      .in('person_id', personIds).eq('status', 'ativo')
      .eq('school_classes.schools.organization_id', organizationId),
  ])
  const out = new Set<DocAudience>()
  if (staff?.length) out.add('obreiro')
  for (const row of (students ?? []) as unknown as { school_classes: { ends_at: string | null; schools: { school_type: string | null } } }[]) {
    const c = row.school_classes
    if (c.ends_at && c.ends_at.slice(0, 10) < today) continue
    const audience = audienceForSchoolType(c.schools.school_type)
    if (audience) out.add(audience)
  }
  return [...out]
}
