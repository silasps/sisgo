import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeDeclarations, normalizeSections, type DocAudience, type DocFormat, type DocSection } from './catalog'

// Link de conferência: leitura dos documentos publicados, sem login e sem assinar.

export type ReviewAnswer = { status: 'ok' | 'mudar'; note: string | null; at: string }
export type ReviewAnswers = Record<string, ReviewAnswer>
export type ReviewDocument = {
  versionId: string; title: string; audience: DocAudience[]; requiresSignature: boolean; format: DocFormat
  sections: DocSection[]; declarations: string[]; answer: ReviewAnswer | null
}
export const REVIEW_DAYS = 30

export async function loadReview(slug: string, token: string) {
  if (!/^[0-9a-f]{48}$/.test(token)) return null
  const db = createAdminClient()
  const { data } = await db.from('org_document_reviews')
    .select('id, organization_id, reviewer_name, answers, expires_at, organizations!inner(name, slug, active)')
    .eq('token', token).eq('organizations.slug', slug).eq('organizations.active', true).maybeSingle()
  if (!data || new Date(data.expires_at) < new Date()) return null
  return {
    db, id: data.id as string, orgId: data.organization_id as string, reviewerName: data.reviewer_name as string,
    orgName: (data.organizations as unknown as { name: string }).name, answers: (data.answers ?? {}) as ReviewAnswers,
  }
}
export type Review = NonNullable<Awaited<ReturnType<typeof loadReview>>>

/** Só a versão que está valendo hoje; rascunho nunca aparece aqui. */
export async function getReviewDocuments(review: Review): Promise<ReviewDocument[]> {
  const { data: docs, error } = await review.db.from('org_documents').select('audience, requires_signature, current_version_id')
    .eq('organization_id', review.orgId).is('archived_at', null).not('current_version_id', 'is', null).order('position').order('created_at')
  if (error) throw new Error(error.message)
  const ids = (docs ?? []).map(d => d.current_version_id as string)
  if (ids.length === 0) return []
  const { data: versions, error: versionError } = await review.db.from('org_document_versions')
    .select('id, title, format, sections, declarations').in('id', ids).eq('status', 'publicado')
  if (versionError) throw new Error(versionError.message)
  return (docs ?? []).flatMap(doc => {
    const v = versions?.find(x => x.id === doc.current_version_id)
    return v ? [{
      versionId: v.id, title: v.title, audience: doc.audience as DocAudience[], requiresSignature: doc.requires_signature, format: v.format as DocFormat,
      sections: normalizeSections(v.sections), declarations: normalizeDeclarations(v.declarations), answer: review.answers[v.id] ?? null,
    }] : []
  })
}
