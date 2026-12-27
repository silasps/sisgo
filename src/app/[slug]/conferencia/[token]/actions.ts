'use server'

import { revalidatePath } from 'next/cache'
import { getReviewDocuments, loadReview, type ReviewAnswer } from '@/lib/org-documents/review'

const EXPIRED = { error: 'Este link venceu ou foi cancelado. Peça outro a quem enviou.' }
const FAILED = { error: 'Não foi possível enviar. Tente de novo.' }

export async function abrirPdfConferencia(slug: string, token: string, versionId: string): Promise<{ url: string } | { error: string }> {
  const review = await loadReview(slug, token)
  if (!review) return EXPIRED
  if (!(await getReviewDocuments(review)).some(d => d.versionId === versionId)) return { error: 'Este documento mudou. Recarregue a página.' }
  const { data: version } = await review.db.from('org_document_versions').select('file_path').eq('id', versionId).maybeSingle()
  if (!version?.file_path) return { error: 'Não foi possível abrir o PDF.' }
  const { data } = await review.db.storage.from('org-documents').createSignedUrl(version.file_path, 3600)
  return data?.signedUrl ? { url: data.signedUrl } : { error: 'Não foi possível abrir o PDF.' }
}

export async function responderConferencia(
  slug: string, token: string, versionId: string, status: 'ok' | 'mudar', note: string,
): Promise<{ answer: ReviewAnswer } | { error: string }> {
  const review = await loadReview(slug, token)
  if (!review) return EXPIRED
  if (!(await getReviewDocuments(review)).some(d => d.versionId === versionId)) return { error: 'Este documento mudou. Recarregue a página.' }
  const text = String(note ?? '').trim().slice(0, 4000)
  if (status !== 'ok' && !text) return { error: 'Escreva o que precisa mudar.' }
  const answer: ReviewAnswer = { status: status === 'ok' ? 'ok' : 'mudar', note: status === 'ok' ? null : text, at: new Date().toISOString() }
  const { data, error } = await review.db.from('org_document_reviews')
    .update({ answers: { ...review.answers, [versionId]: answer } }).eq('id', review.id).select('id')
  if (error || !data?.length) return FAILED
  revalidatePath(`/${slug}/configuracoes/documentos`)
  return { answer }
}
