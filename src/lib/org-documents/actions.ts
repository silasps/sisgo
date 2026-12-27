'use server'

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { isValidCpf } from '@/lib/school/eventForm'
import { getRequiredDocuments, getSubjectDocuments } from './pending'
import { resolveDocSubject, type DocSource } from './subject'
import { signatureHash } from './sign'

// Leitura e assinatura pela própria pessoa (link da inscrição ou conta
// logada). Quem é a pessoa e quais documentos são dela sai sempre do servidor.
// Os erros voltam como código, traduzido na tela (lib/i18n/orgDocuments).

export type DocActionError =
  | 'sem_acesso' | 'nao_encontrado' | 'declaracoes' | 'nome' | 'cpf' | 'cpf_diferente' | 'passaporte'
  | 'responsavel' | 'falha'

const cleanName = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 160)
const isFullName = (v: string) => /\p{L}{2,}.*\s.*\p{L}{2,}/u.test(v)

async function loadDocument(source: DocSource, versionId: string) {
  const db = createAdminClient()
  const subject = await resolveDocSubject(db, source)
  if (!subject) return { error: 'sem_acesso' as const }
  const doc = (await getSubjectDocuments(db, subject)).find(d => d.versionId === versionId)
  if (!doc) return { error: 'nao_encontrado' as const }
  return { db, subject, doc }
}

/** Link temporário do PDF, gerado ao abrir (o formulário pode levar horas para ser preenchido). */
export async function abrirPdfDocumento(source: DocSource, versionId: string): Promise<{ url: string } | { error: DocActionError }> {
  const ctx = await loadDocument(source, versionId)
  if ('error' in ctx) return { error: ctx.error! }
  const { data: version } = await ctx.db.from('org_document_versions').select('file_path').eq('id', versionId).maybeSingle()
  if (!version?.file_path) return { error: 'nao_encontrado' }
  const { data } = await ctx.db.storage.from('org-documents').createSignedUrl(version.file_path, 3600)
  return data?.signedUrl ? { url: data.signedUrl } : { error: 'falha' }
}

export type SignInput = {
  versionId: string
  name: string
  documentType: 'cpf' | 'passaporte'
  document: string
  declarations: string[]
  guardianName?: string
  guardianDocument?: string
  openedAt?: string | null
}

export async function assinarDocumento(source: DocSource, input: SignInput): Promise<{ ok: true; signedAt: string } | { error: DocActionError }> {
  const ctx = await loadDocument(source, input.versionId)
  if ('error' in ctx) return { error: ctx.error! }
  const { db, subject, doc } = ctx
  if (!doc.requiresSignature) return { error: 'nao_encontrado' }
  if (doc.status === 'assinado') return { ok: true, signedAt: doc.signedAt! }

  const accepted = new Set((input.declarations ?? []).map(String))
  if (doc.declarations.some(d => !accepted.has(d))) return { error: 'declaracoes' }

  const name = cleanName(input.name)
  if (!isFullName(name)) return { error: 'nome' }
  const isCpf = input.documentType !== 'passaporte'
  const document = isCpf ? String(input.document ?? '').replace(/\D/g, '') : String(input.document ?? '').replace(/[^\w-]/g, '').toUpperCase().slice(0, 30)
  if (isCpf && !isValidCpf(document)) return { error: 'cpf' }
  if (isCpf && subject.knownCpf && subject.knownCpf !== document) return { error: 'cpf_diferente' }
  if (!isCpf && document.length < 5) return { error: 'passaporte' }

  let guardianName: string | null = null
  let guardianDocument: string | null = null
  if (subject.isMinor) {
    guardianName = cleanName(input.guardianName)
    guardianDocument = String(input.guardianDocument ?? '').replace(/\D/g, '')
    if (!isFullName(guardianName) || !isValidCpf(guardianDocument) || guardianDocument === document) return { error: 'responsavel' }
  }

  const hdrs = await headers()
  const ip = hdrs.get('x-forwarded-for')?.split(',')[0]?.trim() || hdrs.get('x-real-ip') || null
  const userAgent = hdrs.get('user-agent')?.slice(0, 400) ?? null
  const signedAt = new Date().toISOString()
  const opened = input.openedAt ? new Date(input.openedAt) : null
  const { error } = await db.from('org_document_signatures').insert({
    organization_id: subject.organizationId,
    document_id: doc.id,
    version_id: doc.versionId,
    person_id: subject.personId,
    staff_application_id: subject.staffApplicationId ?? null,
    school_application_id: subject.schoolApplicationId ?? null,
    status: 'assinado',
    signer_name: name,
    signer_document_type: isCpf ? 'cpf' : 'passaporte',
    signer_document: document,
    guardian_name: guardianName,
    guardian_document: guardianDocument,
    declarations: doc.declarations,
    content_hash: doc.contentHash,
    ip,
    user_agent: userAgent,
    opened_at: opened && !Number.isNaN(opened.getTime()) ? opened.toISOString() : null,
    signed_at: signedAt,
    signature_hash: signatureHash({
      versionId: doc.versionId, contentHash: doc.contentHash, signerName: name,
      signerDocumentType: isCpf ? 'cpf' : 'passaporte', signerDocument: document,
      guardianName, guardianDocument, declarations: doc.declarations, ip, userAgent, signedAt,
    }),
    created_by: subject.userId,
  })
  // 23505: já assinada em outra aba ou clique duplo.
  if (error && error.code !== '23505') {
    console.error('[org-documents] assinatura:', error.message)
    return { error: 'falha' }
  }
  await afterAnswer(source, db, subject)
  return { ok: true, signedAt }
}

/** Não pode declarar algo: registra o pedido de conversa e deixa a inscrição seguir. */
export async function pedirConversaDocumento(source: DocSource, versionId: string, note: string): Promise<{ ok: true } | { error: DocActionError }> {
  const ctx = await loadDocument(source, versionId)
  if ('error' in ctx) return { error: ctx.error! }
  const { db, subject, doc } = ctx
  if (!doc.requiresSignature || doc.status === 'assinado') return { error: 'nao_encontrado' }
  if (doc.status === 'conversa') return { ok: true }
  const { error } = await db.from('org_document_signatures').insert({
    organization_id: subject.organizationId,
    document_id: doc.id,
    version_id: doc.versionId,
    person_id: subject.personId,
    staff_application_id: subject.staffApplicationId ?? null,
    school_application_id: subject.schoolApplicationId ?? null,
    status: 'conversa_solicitada',
    conversation_note: String(note ?? '').trim().slice(0, 1000) || null,
    content_hash: doc.contentHash,
    created_by: subject.userId,
  })
  if (error) {
    console.error('[org-documents] conversa:', error.message)
    return { error: 'falha' }
  }
  await afterAnswer(source, db, subject)
  return { ok: true }
}

async function afterAnswer(
  source: DocSource,
  db: ReturnType<typeof createAdminClient>,
  subject: { organizationId: string; userId: string | null } & Parameters<typeof getRequiredDocuments>[1],
) {
  if (source.tipo !== 'conta') return
  // Tudo respondido: o aviso volta a poder ser adiado quando sair documento novo.
  if (subject.userId && (await getRequiredDocuments(db, subject)).every(d => d.status !== 'pendente')) {
    await db.from('organization_users').update({ document_reminder_skips: 0 })
      .eq('organization_id', subject.organizationId).eq('user_id', subject.userId)
  }
  revalidatePath(`/${source.slug}`, 'layout')
}
