'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { revalidatePath } from 'next/cache'
import { basicImageSanity } from '@/lib/documents/basicImageSanity'
import { classifyDocument, type DocumentKind } from '@/lib/documents/classifyDocument'
import { assertCanEditSchoolApplicationData } from '@/lib/school/schoolApplicationEdit'

const DOCUMENT_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

const DOCUMENT_KIND_BY_KEY: Record<string, DocumentKind> = {
  doc_foto: 'foto',
  doc_rg_frente: 'rg_frente',
  doc_rg_verso: 'rg_verso',
  doc_cnh: 'cnh',
  doc_passaporte: 'passaporte',
}

// Mesma regra do resto da edição do formulário: DH sempre; líder da escola
// só com a inscrição em andamento (ver lib/school/schoolApplicationEdit.ts).
async function assertCanEdit(organizationId: string, applicationId: string) {
  await assertCanEditSchoolApplicationData(organizationId, applicationId)
}

// Deixa o DH/líder anexar (ou substituir) um documento da Seção 15 direto
// pela tela de edição — útil quando o candidato preencheu tudo mas nunca
// conseguiu enviar a foto/documento pelo próprio celular, ou quando a
// equipe já recebeu o arquivo por outro meio (e-mail, WhatsApp) e precisa
// só registrar no sistema. Mesmo padrão de anexarDocumentos
// (formulario/[token]/actions.ts), mas autenticado por papel/organização
// em vez de token — funciona com a inscrição em qualquer status.
export async function anexarDocumentoAdmin(
  params: { slug: string; organizationId: string; applicationId: string; key: string },
  formData: FormData
) {
  await assertCanEdit(params.organizationId, params.applicationId)
  const sb = createAdminClient()

  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return { error: 'Selecione um arquivo.' }
  if (!DOCUMENT_TYPES[file.type]) return { error: 'Envie uma imagem (JPG, PNG ou WebP) ou PDF.' }
  if (file.size > 10 * 1024 * 1024) return { error: 'O arquivo deve ter no máximo 10 MB.' }

  const fileBuffer = Buffer.from(await file.arrayBuffer())
  const sanity = await basicImageSanity(fileBuffer, file.type)
  if (!sanity.valid) return { error: sanity.reason }
  const kind = DOCUMENT_KIND_BY_KEY[params.key]
  if (kind) {
    const classification = await classifyDocument(fileBuffer, file.type, kind)
    if (!classification.valid) return { error: classification.reason ?? 'Essa imagem não parece ser o documento pedido.' }
  }

  const { data: app } = await sb
    .from('school_applications')
    .select('id, form_data')
    .eq('id', params.applicationId)
    .eq('organization_id', params.organizationId)
    .single()
  if (!app) return { error: 'Inscrição não encontrada.' }

  const existing = (app.form_data as Record<string, unknown>) ?? {}
  const existingS15 = (existing.s15 as Record<string, { path?: string }>) ?? {}
  const previous = existingS15[params.key]

  const path = `${params.organizationId}/${app.id}/${params.key}-${Date.now()}.${DOCUMENT_TYPES[file.type]}`
  const { error: uploadError } = await sb.storage.from('application-documents').upload(path, fileBuffer, {
    contentType: file.type,
    upsert: false,
  })
  if (uploadError) return { error: 'Não foi possível enviar o arquivo. Tente novamente.' }

  const updatedS15 = {
    ...existingS15,
    [params.key]: { path, name: file.name, type: file.type, size: file.size, uploaded_at: new Date().toISOString() },
  }
  await sb.from('school_applications').update({ form_data: { ...existing, s15: updatedS15 } }).eq('id', app.id)
  if (previous?.path) await sb.storage.from('application-documents').remove([previous.path])

  revalidatePath(`/${params.slug}/inscricoes/formulario/${app.id}`)
  revalidatePath(`/${params.slug}/inscricoes/formulario/${app.id}/editar`)
  return { success: true }
}

// Mesma ideia, mas pro comprovante de pagamento (só aparece na edição
// quando a escola exige — schools.form_config.payment_info).
export async function anexarComprovanteAdmin(
  params: { slug: string; organizationId: string; applicationId: string },
  formData: FormData
) {
  await assertCanEdit(params.organizationId, params.applicationId)
  const sb = createAdminClient()

  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return { error: 'Selecione um arquivo.' }
  if (!DOCUMENT_TYPES[file.type]) return { error: 'Envie uma imagem (JPG, PNG ou WebP) ou PDF.' }
  if (file.size > 10 * 1024 * 1024) return { error: 'O arquivo deve ter no máximo 10 MB.' }

  const fileBuffer = Buffer.from(await file.arrayBuffer())
  const sanity = await basicImageSanity(fileBuffer, file.type)
  if (!sanity.valid) return { error: sanity.reason }
  const classification = await classifyDocument(fileBuffer, file.type, 'comprovante_pagamento')
  if (!classification.valid) return { error: classification.reason ?? 'Essa imagem não parece um comprovante de pagamento.' }

  const { data: app } = await sb
    .from('school_applications')
    .select('id, form_data')
    .eq('id', params.applicationId)
    .eq('organization_id', params.organizationId)
    .single()
  if (!app) return { error: 'Inscrição não encontrada.' }

  const existing = (app.form_data as Record<string, unknown>) ?? {}
  const previous = existing.payment_receipt as { path?: string } | undefined

  const path = `${params.organizationId}/${app.id}/comprovante-${Date.now()}.${DOCUMENT_TYPES[file.type]}`
  const { error: uploadError } = await sb.storage.from('payment-receipts').upload(path, fileBuffer, {
    contentType: file.type,
    upsert: false,
  })
  if (uploadError) return { error: 'Não foi possível enviar o arquivo. Tente novamente.' }

  await sb.from('school_applications').update({
    form_data: {
      ...existing,
      payment_receipt: { path, name: file.name, type: file.type, size: file.size, uploaded_at: new Date().toISOString() },
    },
  }).eq('id', app.id)
  if (previous?.path) await sb.storage.from('payment-receipts').remove([previous.path])

  revalidatePath(`/${params.slug}/inscricoes/formulario/${app.id}`)
  revalidatePath(`/${params.slug}/inscricoes/formulario/${app.id}/editar`)
  return { success: true }
}
