'use server'

import { randomBytes, randomUUID } from 'crypto'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import {
  AUDIENCES, CONFIRM_MARK, DOC_KINDS, getDocKind, normalizeDeclarations, normalizeSections,
  type DocAudience, type DocFormat, type DocSection,
} from '@/lib/org-documents/catalog'
import { contentHash, fileHash } from '@/lib/org-documents/sign'
import { REVIEW_DAYS } from '@/lib/org-documents/review'
import { requireDocumentManager } from './auth'

type Result = { ok: true } | { error: string }
const NO_ACCESS = { error: 'Você não tem acesso a esta ação.' }
const FAILED = { error: 'Não foi possível salvar. Tente de novo.' }
const MAX_PDF = 10 * 1024 * 1024

type Ctx = NonNullable<Awaited<ReturnType<typeof requireDocumentManager>>>

async function getDocument(ctx: Ctx, documentId: string) {
  const { data } = await ctx.db.from('org_documents')
    .select('id, title, audience, current_version_id, archived_at').eq('id', documentId).eq('organization_id', ctx.orgId).maybeSingle()
  return data
}
async function getDraft(ctx: Ctx, documentId: string) {
  const { data } = await ctx.db.from('org_document_versions').select('*')
    .eq('document_id', documentId).eq('organization_id', ctx.orgId).eq('status', 'rascunho').maybeSingle()
  return data
}
function refresh(slug: string, documentId?: string) {
  revalidatePath(`/${slug}/configuracoes/documentos`)
  if (documentId) revalidatePath(`/${slug}/configuracoes/documentos/${documentId}`)
}

export async function criarDocumento(slug: string, fd: FormData) {
  const ctx = await requireDocumentManager(slug)
  const kindName = String(fd.get('kind') ?? '')
  if (!ctx || !DOC_KINDS.some(k => k.kind === kindName)) return
  const kind = getDocKind(kindName)
  const format: DocFormat = fd.get('format') === 'pdf' ? 'pdf' : 'secoes'
  const title = kind.kind === 'outro' ? 'Novo documento' : kind.label
  const { count } = await ctx.db.from('org_documents').select('id', { count: 'exact', head: true }).eq('organization_id', ctx.orgId)
  const { data: doc, error } = await ctx.db.from('org_documents').insert({
    organization_id: ctx.orgId, kind: kind.kind, title, audience: kind.audience, position: count ?? 0, created_by: ctx.userId,
  }).select('id').single()
  if (error || !doc) throw new Error('Não foi possível criar o documento.')
  const { error: versionError } = await ctx.db.from('org_document_versions').insert({
    organization_id: ctx.orgId, document_id: doc.id, version: 1, title, format,
    sections: kind.topics.map(t => ({ title: t.title, body: '', side: t.side ?? 'ambos' })),
    declarations: kind.declarations, created_by: ctx.userId,
  })
  if (versionError) {
    await ctx.db.from('org_documents').delete().eq('id', doc.id)
    throw new Error('Não foi possível criar o documento.')
  }
  refresh(slug)
  redirect(`/${slug}/configuracoes/documentos/${doc.id}`)
}

/** Quem lê e assina: vale na hora, inclusive para o documento já publicado. */
export async function salvarPublico(slug: string, documentId: string, input: { audience: string[]; requiresSignature: boolean; summary: string }): Promise<Result> {
  const ctx = await requireDocumentManager(slug)
  if (!ctx) return NO_ACCESS
  const audience = AUDIENCES.filter(a => input.audience.includes(a)) as DocAudience[]
  if (audience.length === 0) return { error: 'Escolha pelo menos um grupo de pessoas.' }
  const { error } = await ctx.db.from('org_documents').update({
    audience, requires_signature: !!input.requiresSignature,
    summary: String(input.summary ?? '').trim().slice(0, 300) || null, updated_at: new Date().toISOString(),
  }).eq('id', documentId).eq('organization_id', ctx.orgId)
  if (error) return FAILED
  refresh(slug, documentId)
  return { ok: true }
}

export type DraftInput = { title: string; format: DocFormat; sections: DocSection[]; declarations: string[] }

async function writeDraft(ctx: Ctx, documentId: string, input: DraftInput): Promise<Result> {
  const title = String(input.title ?? '').trim().slice(0, 160)
  if (!title) return { error: 'Dê um nome ao documento.' }
  const { data, error } = await ctx.db.from('org_document_versions').update({
    title, format: input.format === 'pdf' ? 'pdf' : 'secoes',
    sections: normalizeSections(input.sections), declarations: normalizeDeclarations(input.declarations),
    updated_at: new Date().toISOString(),
  }).eq('document_id', documentId).eq('organization_id', ctx.orgId).eq('status', 'rascunho').select('id')
  if (error) return FAILED
  if (!data?.length) return { error: 'Este rascunho já foi publicado ou descartado. Recarregue a página.' }
  // Enquanto nunca foi publicado, a lista mostra o nome do rascunho.
  await ctx.db.from('org_documents').update({ title }).eq('id', documentId).eq('organization_id', ctx.orgId).is('current_version_id', null)
  return { ok: true }
}

export async function salvarRascunho(slug: string, documentId: string, input: DraftInput): Promise<Result> {
  const ctx = await requireDocumentManager(slug)
  if (!ctx) return NO_ACCESS
  const res = await writeDraft(ctx, documentId, input)
  if ('ok' in res) refresh(slug, documentId)
  return res
}

/** O PDF vai direto do navegador para o armazenamento; aqui só sai a autorização. */
export async function prepararEnvioPdf(slug: string, documentId: string): Promise<{ url: string; path: string } | { error: string }> {
  const ctx = await requireDocumentManager(slug)
  if (!ctx) return NO_ACCESS
  if (!await getDraft(ctx, documentId)) return { error: 'Crie uma nova versão antes de trocar o PDF.' }
  const path = `${ctx.orgId}/${documentId}/${randomUUID()}.pdf`
  const { data, error } = await ctx.db.storage.from('org-documents').createSignedUploadUrl(path)
  return error || !data ? { error: 'Não foi possível enviar o PDF. Tente de novo.' } : { url: data.signedUrl, path }
}

export async function anexarPdf(slug: string, documentId: string, path: string, name: string): Promise<Result> {
  const ctx = await requireDocumentManager(slug)
  if (!ctx) return NO_ACCESS
  if (!path.startsWith(`${ctx.orgId}/${documentId}/`) || path.includes('..')) return NO_ACCESS
  const draft = await getDraft(ctx, documentId)
  if (!draft) return { error: 'Crie uma nova versão antes de trocar o PDF.' }
  const bucket = ctx.db.storage.from('org-documents')
  const { data: file } = await bucket.download(path)
  if (!file) return { error: 'O PDF não chegou inteiro. Tente de novo.' }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length > MAX_PDF || new TextDecoder('latin1').decode(bytes.slice(0, 1024)).indexOf('%PDF-') === -1) {
    await bucket.remove([path])
    return { error: 'O arquivo precisa ser um PDF de até 10 MB.' }
  }
  const { data: updated, error } = await ctx.db.from('org_document_versions').update({
    format: 'pdf', file_path: path, file_name: String(name).slice(0, 200), file_size: bytes.length, file_hash: fileHash(bytes),
    updated_at: new Date().toISOString(),
  }).eq('id', draft.id).eq('status', 'rascunho').select('id')
  if (error || !updated?.length) { await bucket.remove([path]); return FAILED }
  if (draft.file_path && draft.file_path !== path) await removeUnusedFile(ctx, draft.file_path)
  refresh(slug, documentId)
  return { ok: true }
}

/** A nova versão começa com o PDF da anterior: só apaga o arquivo se nenhuma versão usa. */
async function removeUnusedFile(ctx: Ctx, path: string) {
  const { count, error } = await ctx.db.from('org_document_versions').select('id', { count: 'exact', head: true }).eq('file_path', path)
  if (!error && count === 0) await ctx.db.storage.from('org-documents').remove([path])
}

export async function publicarDocumento(slug: string, documentId: string, input: DraftInput, requiresResign: boolean): Promise<Result> {
  const ctx = await requireDocumentManager(slug)
  if (!ctx) return NO_ACCESS
  const doc = await getDocument(ctx, documentId)
  if (!doc || doc.archived_at) return NO_ACCESS
  const saved = await writeDraft(ctx, documentId, input)
  if ('error' in saved) return saved
  const draft = await getDraft(ctx, documentId)
  if (!draft) return FAILED
  const sections = normalizeSections(draft.sections)
  const declarations = normalizeDeclarations(draft.declarations)
  if (declarations.length === 0) return { error: 'Escreva pelo menos uma frase para a pessoa marcar ao assinar.' }
  if (draft.format === 'pdf') {
    if (!draft.file_path || !draft.file_hash) return { error: 'Envie o PDF antes de publicar.' }
  } else {
    if (sections.length === 0) return { error: 'Escreva pelo menos uma seção antes de publicar.' }
    const empty = sections.find(s => !s.title || !s.body)
    if (empty) return { error: `Falta preencher a seção "${empty.title || 'sem título'}". Escreva o texto ou remova a seção.` }
  }
  const text = [draft.title, ...(draft.format === 'pdf' ? [] : sections.flatMap(s => [s.title, s.body])), ...declarations].join('\n')
  if (text.toLowerCase().includes(CONFIRM_MARK)) return { error: `Ainda há trechos marcados com ${CONFIRM_MARK}. Complete-os antes de publicar.` }

  const now = new Date().toISOString()
  const { data: published, error } = await ctx.db.from('org_document_versions').update({
    status: 'publicado', sections, declarations,
    content_hash: contentHash({ title: draft.title, format: draft.format, sections, fileHash: draft.file_hash, declarations }),
    // A primeira publicação sempre pede assinatura.
    requires_resign: doc.current_version_id ? !!requiresResign : true,
    published_at: now, published_by: ctx.userId, updated_at: now,
  }).eq('id', draft.id).eq('status', 'rascunho').select('id')
  if (error || !published?.length) return FAILED
  const { error: docError } = await ctx.db.from('org_documents')
    .update({ current_version_id: draft.id, title: draft.title, updated_at: now }).eq('id', documentId).eq('organization_id', ctx.orgId)
  if (docError) return FAILED
  revalidatePath(`/${slug}`, 'layout')
  return { ok: true }
}

export async function criarNovaVersao(slug: string, documentId: string) {
  const ctx = await requireDocumentManager(slug)
  if (!ctx) return
  const doc = await getDocument(ctx, documentId)
  if (!doc?.current_version_id) return
  const { data: current } = await ctx.db.from('org_document_versions').select('*').eq('id', doc.current_version_id).single()
  if (!current) return
  // Já existe rascunho (duas abas): o índice único recusa e a tela mostra o que existe.
  const { error } = await ctx.db.from('org_document_versions').insert({
    organization_id: ctx.orgId, document_id: documentId, version: current.version + 1, title: current.title, format: current.format,
    sections: current.sections, declarations: current.declarations, file_path: current.file_path, file_name: current.file_name,
    file_size: current.file_size, file_hash: current.file_hash, created_by: ctx.userId,
  })
  if (error && error.code !== '23505') throw new Error('Não foi possível criar a nova versão.')
  refresh(slug, documentId)
}

/** Descarta o rascunho; se o documento nunca foi publicado, some por inteiro. */
export async function descartarRascunho(slug: string, documentId: string) {
  const ctx = await requireDocumentManager(slug)
  if (!ctx) return
  const [doc, draft] = await Promise.all([getDocument(ctx, documentId), getDraft(ctx, documentId)])
  if (!doc || !draft) return
  await ctx.db.from('org_document_versions').delete().eq('id', draft.id).eq('status', 'rascunho')
  if (!doc.current_version_id) await ctx.db.from('org_documents').delete().eq('id', documentId).eq('organization_id', ctx.orgId)
  if (draft.file_path) await removeUnusedFile(ctx, draft.file_path)
  refresh(slug, documentId)
  if (!doc.current_version_id) redirect(`/${slug}/configuracoes/documentos`)
}

/** Arquivado deixa de ser pedido; as assinaturas continuam guardadas. */
export async function arquivarDocumento(slug: string, documentId: string, archive: boolean) {
  const ctx = await requireDocumentManager(slug)
  if (!ctx) return
  await ctx.db.from('org_documents').update({ archived_at: archive ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
    .eq('id', documentId).eq('organization_id', ctx.orgId)
  revalidatePath(`/${slug}`, 'layout')
}

/** Link para alguém da liderança ler os documentos publicados e responder. */
export async function criarConferencia(slug: string, fd: FormData) {
  const ctx = await requireDocumentManager(slug)
  const reviewer = String(fd.get('reviewer') ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
  if (!ctx || !reviewer) return
  const { error } = await ctx.db.from('org_document_reviews').insert({
    organization_id: ctx.orgId, token: randomBytes(24).toString('hex'), reviewer_name: reviewer,
    expires_at: new Date(Date.now() + REVIEW_DAYS * 86_400_000).toISOString(), created_by: ctx.userId,
  })
  if (error) throw new Error('Não foi possível criar o link.')
  refresh(slug)
}

export async function cancelarConferencia(slug: string, id: string) {
  const ctx = await requireDocumentManager(slug)
  if (!ctx) return
  const { error } = await ctx.db.from('org_document_reviews').delete().eq('id', id).eq('organization_id', ctx.orgId)
  if (error) throw new Error('Não foi possível excluir o link.')
  refresh(slug)
}
