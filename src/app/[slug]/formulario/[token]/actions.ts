'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { sanitizeReceiptCheck } from '@/lib/payments/receiptCheck'
import { headers } from 'next/headers'
import { basicImageSanity } from '@/lib/documents/basicImageSanity'
import { classifyDocument, type DocumentKind } from '@/lib/documents/classifyDocument'
import { findOrCreatePersonFromApplication } from '@/lib/people/findOrCreatePerson'
import { applicationPeople, checkSubmissionCapacity, isRegistrationOpen } from '@/lib/students/classCapacity'
import { computeLodgingTotal } from '@/lib/school/lodgingPrice'
import { resolveFormConfig, type FormConfig } from '@/lib/school/formConfig'
import { isDirectEnrollmentType } from '@/lib/schools'
import { priceForFormData, readEventData } from '@/lib/school/eventForm'
import { incompleteStudentSections, missingStudentFields, studentCompletionContext } from '@/lib/school/applicationCompletion'
import { STUDENT_CHOICE_FIELDS, withStudentSection } from '@/lib/school/studentReference'
import { getRequiredDocuments } from '@/lib/org-documents/pending'
import { linkSchoolSignaturesToPerson, resolveDocSubject } from '@/lib/org-documents/subject'
import { getOrgDocDict } from '@/lib/i18n/orgDocuments'
import { loadEventFormContext } from '@/lib/school/eventFormServer'

const EDITABLE_SECTIONS = new Set([1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])

async function getEditableApplication(token: string, slug: string) {
  const sb = createAdminClient()

  const { data: app } = await sb
    .from('school_applications')
    .select('id, organization_id, status, form_data, current_section, token_expires_at, class_id, school_id')
    .eq('token', token)
    .single()

  if (!app) return { error: 'Formulário não encontrado.' }
  if (app.status !== 'rascunho') return { error: 'Este formulário não pode mais ser editado.' }
  if (new Date(app.token_expires_at) < new Date()) return { error: 'Este link expirou.' }

  const { data: org } = await sb
    .from('organizations')
    .select('slug, active')
    .eq('id', app.organization_id)
    .single()

  if (!org?.active || org.slug !== slug) return { error: 'Formulário não encontrado.' }

  return { app, sb }
}

type EditableApp = Extract<Awaited<ReturnType<typeof getEditableApplication>>, { app: unknown }>['app']

async function getCompletionContext(sb: ReturnType<typeof createAdminClient>, app: EditableApp) {
  const [{ data: school, error }, { data: turma, error: classError }] = await Promise.all([
    sb.from('schools').select('school_type, form_config').eq('id', app.school_id).single(),
    app.class_id
      ? sb.from('school_classes').select('form_config, quota_homens, quota_mulheres, quota_casais, quota_familias').eq('id', app.class_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  // Sem a configuração, cobraria campos que a escola ocultou.
  if (error || classError) throw new Error('Não foi possível conferir o formulário. Tente de novo.')
  return studentCompletionContext(school as Parameters<typeof studentCompletionContext>[0], turma as Parameters<typeof studentCompletionContext>[1])
}

const MISSING_ERROR = 'Preencha os campos obrigatórios desta seção.'

// Primeira seção por concluir. A pessoa volta para ela em vez de pagar ou enviar.
async function incompleteSectionError(sb: ReturnType<typeof createAdminClient>, app: EditableApp) {
  const [first] = incompleteStudentSections(app.form_data, await getCompletionContext(sb, app))
  if (!first) return null
  await sb.from('school_applications').update({ current_section: first.section }).eq('id', app.id)
  return { error: 'Falta completar uma seção do formulário.', section: first.section, incomplete: true }
}

// `nextSection` é a seção pra onde o usuário está indo AGORA (a seguinte, se
// avançou; a anterior, se voltou) — current_section grava exatamente isso,
// sem "Math.max". Um max ali parecia seguro (não perder progresso), mas
// quebrava o caso de voltar pra revisar uma seção anterior: ao recarregar, a
// pessoa caía de volta no ponto mais avançado já alcançado, não na seção
// onde estava de fato revisando.
export async function salvarSecao(slug: string, token: string, section: number, data: Record<string, unknown>, nextSection: number) {
  if (!EDITABLE_SECTIONS.has(section)) return { error: 'Seção inválida.' }

  const result = await getEditableApplication(token, slug)
  if ('error' in result) return { error: result.error }

  const { app, sb } = result

  const existing = (app.form_data as Record<string, unknown>) ?? {}
  const updated = withStudentSection(existing, section, data)
  // Para a frente (ou concluindo a última), só com a seção completa. O
  // navegador já confere; aqui é a trava que vale. Voltar guarda o que houver.
  if (nextSection >= section) {
    const ctx = await getCompletionContext(sb, app)
    const missing = missingStudentFields(section, updated, ctx)
    // A seção 10 deixa mudar quem responde: confere também o que ela altera na 8.
    if (section === 10) missing.push(...missingStudentFields(8, updated, ctx).filter(f => STUDENT_CHOICE_FIELDS.includes(f)))
    if (missing.length > 0) return { error: MISSING_ERROR, missing }
  }

  await sb.from('school_applications').update({
    form_data: updated,
    current_section: nextSection,
  }).eq('id', app.id)

  return { success: true }
}

// Pra navegar sem salvar: pra trás saindo da seção 15 (só arquivo — salvarSecao
// sobrescreveria os documentos já enviados com {} se fosse usada aqui).
// Sem isso, current_section ficava parado na 15/16 e o reload não voltava
// pra seção certa.
export async function atualizarSecaoAtual(slug: string, token: string, nextSection: number) {
  const result = await getEditableApplication(token, slug)
  if ('error' in result) return { error: result.error }
  const { app, sb } = result
  // Nunca passa da primeira seção por concluir.
  const [first] = incompleteStudentSections(app.form_data, await getCompletionContext(sb, app))
  await sb.from('school_applications')
    .update({ current_section: first ? Math.min(nextSection, first.section) : nextSection }).eq('id', app.id)
  return { success: true }
}

// Documentos da instituição ainda sem assinatura (evento não tem). Devolve a
// mensagem de erro, ou null se está tudo respondido.
async function pendingDocumentsError(slug: string, token: string, formData: unknown): Promise<string | null> {
  const db = createAdminClient()
  const subject = await resolveDocSubject(db, { tipo: 'aluno', slug, token })
  if (!subject) return null
  const documents = await getRequiredDocuments(db, subject)
  if (documents.every(doc => doc.status !== 'pendente')) return null
  return getOrgDocDict((formData as Record<string, Record<string, string>> | null)?.prefill?.idioma).missing_error
}

// Chamada ao terminar a última seção, ANTES da tela de pagamento — a pessoa
// não pode pagar por uma vaga que já acabou (ver checkSubmissionCapacity).
// enviarFormulario e anexarComprovante checam de novo.
export async function conferirVagas(slug: string, token: string) {
  const result = await getEditableApplication(token, slug)
  if ('error' in result) return { error: result.error }
  const incomplete = await incompleteSectionError(result.sb, result.app)
  if (incomplete) return incomplete
  const docsError = await pendingDocumentsError(slug, token, result.app.form_data)
  if (docsError) return { error: docsError, section: 17 }
  const capacityError = await checkSubmissionCapacity(result.sb, result.app)
  if (capacityError) return { error: capacityError }
  return { success: true }
}

export async function enviarFormulario(slug: string, token: string) {
  const result = await getEditableApplication(token, slug)
  if ('error' in result) return { error: result.error }

  const { app, sb } = result

  const incomplete = await incompleteSectionError(sb, app)
  if (incomplete) return incomplete

  const docsError = await pendingDocumentsError(slug, token, app.form_data)
  if (docsError) return { error: docsError, section: 17 }

  if (app.class_id) {
    const { data: turma } = await sb
      .from('school_classes')
      .select('registrations_open, registration_deadline')
      .eq('id', app.class_id)
      .maybeSingle()
    if (turma && !isRegistrationOpen(turma)) {
      return { error: 'O prazo de inscrição para esta turma já encerrou.' }
    }
  }

  const capacityError = await checkSubmissionCapacity(sb, app)
  if (capacityError) return { error: capacityError }

  // Comprovante obrigatório quando a escola configurou pagamento (texto e/ou
  // PIX) — o formulário só chama o envio depois de anexar, mas a regra vale
  // aqui também, não só no navegador.
  const { data: schoolPayment } = await sb
    .from('school_applications')
    .select('schools(form_config)')
    .eq('id', app.id)
    .single()
  const schoolConfig = (schoolPayment?.schools as unknown as { form_config: FormConfig | null } | null)?.form_config ?? null
  const { paymentInfo: requiredPaymentInfo, pix: requiredPix } = resolveFormConfig(schoolConfig, null)
  if ((requiredPaymentInfo || requiredPix) && !(app.form_data as Record<string, unknown> | null)?.payment_receipt) {
    return { error: 'Anexe o comprovante de pagamento para concluir a inscrição.' }
  }

  await sb.from('school_applications')
    .update({ status: 'enviado' })
    .eq('id', app.id)

  // Atualiza pré-inscrição para "em_analise" para visibilidade no admin
  const { data: appFull } = await sb
    .from('school_applications')
    .select('interest_form_id, organization_id, school_id, class_id, form_data')
    .eq('id', app.id)
    .single()

  if (appFull?.interest_form_id) {
    await sb.from('school_interest_forms')
      .update({ status: 'em_analise' })
      .eq('id', appFull.interest_form_id)
  } else if (appFull?.class_id) {
    // Sem pré-inscrição prévia = veio do link único de matrícula direta
    // (hoje só seminário): o candidato nunca preenche um formulário curto
    // separado, mas a partir daqui o fluxo é IDÊNTICO ao de uma ETED —
    // aparece em Inscrições e precisa do DH/líder clicar "Aceitar aluno"
    // pra virar aluno de fato. Por isso cria o interest_form só agora, na
    // hora do envio, e linka de volta — reaproveita a mesma tela/ação de
    // aprovação já existente (aprovar() em inscricoes/page.tsx) sem
    // precisar duplicar nada.
    const { data: school } = await sb.from('schools').select('school_type').eq('id', appFull.school_id).single()
    if (isDirectEnrollmentType(school?.school_type)) {
      const formData = (appFull.form_data as Record<string, unknown>) ?? {}
      const person = await findOrCreatePersonFromApplication(sb, appFull.organization_id, formData)
      if (person) {
        await linkSchoolSignaturesToPerson(sb, app.id, person.personId)
        const s5 = (formData.s5 as Record<string, string> | undefined) ?? {}
        const { data: interestForm } = await sb.from('school_interest_forms').insert({
          organization_id: appFull.organization_id,
          school_id: appFull.school_id,
          class_id: appFull.class_id,
          person_id: person.personId,
          full_name: person.fullName,
          email: (s5.email ?? '').trim().toLowerCase(),
          phone: (s5.celular ?? '').trim() || null,
          status: 'em_analise',
        }).select('id').single()
        if (interestForm) {
          await sb.from('school_applications').update({ interest_form_id: interestForm.id }).eq('id', app.id)
        }
      }
    }
  }

  // E-mail de confirmação pro candidato — avisa que a inscrição chegou e já
  // entrega as informações do evento (valores, hospedagem etc.) que a
  // escola tiver configurado em Configurar formulário. Nunca bloqueia o
  // envio do formulário em si: falha de e-mail só fica em email_logs.
  if (appFull) {
    const formData = (appFull.form_data as Record<string, unknown>) ?? {}
    const s1 = (formData.s1 as Record<string, string> | undefined) ?? {}
    const s5 = (formData.s5 as Record<string, string> | undefined) ?? {}
    const candidateEmail = (s5.email ?? '').trim()
    if (candidateEmail) {
      const [{ data: school }, { data: org }, { data: turmaInfo }] = await Promise.all([
        sb.from('schools').select('name, contact_email, form_config').eq('id', appFull.school_id).single(),
        sb.from('organizations').select('name').eq('id', appFull.organization_id).single(),
        appFull.class_id
          ? sb.from('school_classes').select('name').eq('id', appFull.class_id).single()
          : Promise.resolve({ data: null as { name: string } | null }),
      ])
      if (school?.contact_email) {
        const config = (school.form_config as { event_info?: string; event_info_pdf?: { path: string } | null } | null) ?? null
        const eventInfoPdfUrl = config?.event_info_pdf?.path
          ? sb.storage.from('school-event-info').getPublicUrl(config.event_info_pdf.path).data.publicUrl
          : null
        // Idioma: prioriza o salvo na pré-inscrição (código real, "pt"/"en"/
        // "es"); sem isso, cai pro que a pessoa escolheu em "fluência de
        // português" (seção 5, só pra estrangeiro) — melhor um palpite do
        // que sempre mandar em português.
        const LANG_WORD_TO_CODE: Record<string, string> = { portugues: 'pt', ingles: 'en', espanhol: 'es' }
        let language: string | null = null
        if (appFull.interest_form_id) {
          const { data: interestFormRow } = await sb.from('school_interest_forms').select('language').eq('id', appFull.interest_form_id).maybeSingle()
          language = interestFormRow?.language ?? null
        }
        if (!language) language = LANG_WORD_TO_CODE[s5.idioma_preferencia_comunicacao ?? ''] ?? null

        const { sendApplicationReceivedEmail } = await import('@/lib/email/sendApplicationReceivedEmail')
        await sendApplicationReceivedEmail({
          to: candidateEmail,
          candidateName: s1.nome || 'Candidato',
          organizationName: org?.name ?? '',
          schoolName: school.name,
          className: turmaInfo?.name ?? '',
          replyTo: school.contact_email,
          organizationId: appFull.organization_id,
          schoolId: appFull.school_id,
          eventInfo: config?.event_info ?? null,
          eventInfoPdfUrl,
          language,
        }).catch(() => {})
      }
    }
  }

  // Passagens por outras instituições do SISGO pelo CPF (com o consentimento
  // da seção 16) + duplicado na própria instituição — ver crossOrgHistory.ts.
  if (appFull) {
    const { data: personRow } = await sb.from('school_applications').select('person_id, interest_form_id').eq('id', app.id).single()
    let personId = (personRow?.person_id as string | null) ?? null
    if (!personId && personRow?.interest_form_id) {
      const { data: f } = await sb.from('school_interest_forms').select('person_id').eq('id', personRow.interest_form_id).maybeSingle()
      personId = f?.person_id ?? null
    }
    const { checkOnSubmit } = await import('@/lib/people/crossOrgHistory')
    await checkOnSubmit({
      organizationId: appFull.organization_id, applicationType: 'aluno', applicationId: app.id,
      personId, formData: appFull.form_data, slug,
    })
  }

  return { success: true }
}

const RECEIPT_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export async function anexarComprovante(slug: string, token: string, formData: FormData) {
  const payerName = (formData.get('pagador_nome') as string | null)?.trim()
  if (!payerName) return { error: 'Informe o nome do responsável pelo pagamento.' }
  const file = formData.get('comprovante')
  if (!(file instanceof File) || file.size === 0) return { error: 'Selecione um arquivo.' }
  if (!RECEIPT_TYPES[file.type]) return { error: 'Envie uma imagem (JPG, PNG ou WebP) ou PDF.' }
  if (file.size > 10 * 1024 * 1024) return { error: 'O arquivo deve ter no máximo 10 MB.' }

  const fileBuffer = Buffer.from(await file.arrayBuffer())
  const sanity = await basicImageSanity(fileBuffer, file.type)
  if (!sanity.valid) return { error: sanity.reason }
  const classification = await classifyDocument(fileBuffer, file.type, 'comprovante_pagamento')
  if (!classification.valid) return { error: classification.reason ?? 'Essa imagem não parece um comprovante de pagamento.' }

  const sb = createAdminClient()
  const { data: app } = await sb
    .from('school_applications')
    .select('id, organization_id, status, form_data, class_id')
    .eq('token', token)
    .single()

  if (!app || !['rascunho', 'enviado', 'em_analise', 'aprovado'].includes(app.status)) {
    return { error: 'Formulário não encontrado.' }
  }
  const { data: org } = await sb.from('organizations').select('slug, active').eq('id', app.organization_id).single()
  if (!org?.active || org.slug !== slug) return { error: 'Formulário não encontrado.' }

  if (app.status === 'rascunho') {
    const capacityError = await checkSubmissionCapacity(sb, app)
    if (capacityError) return { error: capacityError }
  }

  const existingData = (app.form_data as Record<string, unknown>) ?? {}

  // Valor esperado pela diária da turma (ver lib/school/lodgingPrice) —
  // gravado junto do comprovante pra equipe conferir sem refazer a conta.
  let expected: Record<string, number> | null = null
  const eventData = readEventData(existingData)
  if (eventData && app.class_id) {
    // Formulário de evento: total por pessoa (faixa de idade, com/sem hospedagem).
    const { data: appSchool } = await sb.from('school_applications').select('school_id').eq('id', app.id).single()
    const ctx = appSchool ? await loadEventFormContext(sb, appSchool.school_id, app.class_id) : null
    if (ctx?.config) {
      const price = priceForFormData(ctx.config, ctx.pricing, existingData)
      expected = {
        daily_rate: ctx.pricing.dailyRate ?? 0,
        nights: price.nights ?? 0,
        people: price.lines.length,
        per_person: price.lines[0]?.base ?? 0,
        total: price.total,
      }
    }
  } else if (app.class_id) {
    const { data: turma } = await sb.from('school_classes').select('daily_rate, base_cost').eq('id', app.class_id).maybeSingle()
    if (turma?.daily_rate != null) {
      const s4 = (existingData.s4 as Record<string, string> | undefined) ?? {}
      const total = computeLodgingTotal(
        { dailyRate: Number(turma.daily_rate), packageCap: turma.base_cost == null ? null : Number(turma.base_cost) },
        { arrival: s4.data_chegada, departure: s4.data_saida, people: applicationPeople(existingData) },
      )
      if (total) expected = { daily_rate: Number(turma.daily_rate), nights: total.nights, people: total.people, per_person: total.perPerson, total: total.total }
    }
  }

  const previous = existingData.payment_receipt as { path?: string } | undefined
  const path = `${app.organization_id}/${app.id}/comprovante-${Date.now()}.${RECEIPT_TYPES[file.type]}`
  const { error: uploadError } = await sb.storage.from('payment-receipts').upload(path, fileBuffer, {
    contentType: file.type,
    upsert: false,
  })
  if (uploadError) return { error: 'Não foi possível enviar o comprovante. Tente novamente.' }

  // Leitura automática feita no aparelho (lib/payments/receiptCheck.ts) — só um indício para a equipe.
  const check = sanitizeReceiptCheck(formData.get('comprovante_check'))
  const paymentReceipt = { path, name: file.name, type: file.type, size: file.size, uploaded_at: new Date().toISOString(), payer_name: payerName, expected, ...(check ? { check } : {}) }
  const { error: updateError } = await sb.from('school_applications')
    .update({ form_data: { ...existingData, payment_receipt: paymentReceipt } })
    .eq('id', app.id)
  if (updateError) {
    await sb.storage.from('payment-receipts').remove([path])
    return { error: 'Não foi possível vincular o comprovante à inscrição.' }
  }
  if (previous?.path) await sb.storage.from('payment-receipts').remove([previous.path])

  return { success: true, fileName: file.name }
}

const DOCUMENT_KEYS = ['doc_foto', 'doc_rg_frente', 'doc_rg_verso', 'doc_cnh', 'doc_outro_1', 'doc_outro_2', 'doc_passaporte'] as const
// "Outro documento" (fallback de quem não tem RG/CNH) fica fora deste mapa
// de propósito — pode ser qualquer tipo de documento de identificação, não
// dá pra validar um formato específico via IA (ver classifyDocument).
const DOCUMENT_KIND_BY_KEY: Partial<Record<typeof DOCUMENT_KEYS[number], DocumentKind>> = {
  doc_foto: 'foto',
  doc_rg_frente: 'rg_frente',
  doc_rg_verso: 'rg_verso',
  doc_cnh: 'cnh',
  doc_passaporte: 'passaporte',
}
const DOCUMENT_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

// Seção 15 (upload de documentos) é só campos de arquivo — salvarSecao não
// serve pra ela, porque tentava gravar o File direto no jsonb (virava
// objeto vazio, nada era enviado de verdade pro Storage). Faz o upload de
// cada arquivo presente no formData e grava só os metadados
// (path/name/type/size) em form_data.s15, igual ao padrão de
// anexarComprovante.
export async function anexarDocumentos(slug: string, token: string, formData: FormData, nextSection: number) {
  const result = await getEditableApplication(token, slug)
  if ('error' in result) return { error: result.error }
  const { app, sb } = result

  const existing = (app.form_data as Record<string, unknown>) ?? {}
  const existingS15 = (existing.s15 as Record<string, { path?: string }>) ?? {}
  const updatedS15: Record<string, unknown> = { ...existingS15 }
  const toRemove: string[] = []

  for (const key of DOCUMENT_KEYS) {
    const file = formData.get(key)
    if (!(file instanceof File) || file.size === 0) {
      // Nenhum arquivo novo pra essa chave — se o botão "excluir" marcou o
      // campo oculto de remoção (ver FileInputField), apaga o que já
      // estava salvo em vez de manter o antigo.
      if (formData.get(`remove_${key}`) === '1') {
        const previous = existingS15[key]
        if (previous?.path) toRemove.push(previous.path)
        delete updatedS15[key]
      }
      continue
    }
    if (!DOCUMENT_TYPES[file.type]) return { error: 'Envie imagens (JPG, PNG ou WebP) ou PDF nos documentos.' }
    if (file.size > 10 * 1024 * 1024) return { error: 'Cada arquivo deve ter no máximo 10 MB.' }

    const fileBuffer = Buffer.from(await file.arrayBuffer())
    const sanity = await basicImageSanity(fileBuffer, file.type)
    if (!sanity.valid) return { error: sanity.reason }
    const kind = DOCUMENT_KIND_BY_KEY[key]
    if (kind) {
      const classification = await classifyDocument(fileBuffer, file.type, kind)
      if (!classification.valid) return { error: classification.reason ?? `A imagem enviada não parece ser o documento pedido ("${key}").` }
    }

    const path = `${app.organization_id}/${app.id}/${key}-${Date.now()}.${DOCUMENT_TYPES[file.type]}`
    const { error: uploadError } = await sb.storage.from('application-documents').upload(path, fileBuffer, {
      contentType: file.type,
      upsert: false,
    })
    if (uploadError) return { error: `Não foi possível enviar "${key}". Tente novamente.` }

    const previous = existingS15[key]
    updatedS15[key] = { path, name: file.name, type: file.type, size: file.size, uploaded_at: new Date().toISOString() }
    if (previous?.path) toRemove.push(previous.path)
  }

  const updated = { ...existing, s15: updatedS15 }
  const missing = nextSection >= 15 ? missingStudentFields(15, updated, await getCompletionContext(sb, app)) : []

  await sb.from('school_applications').update({
    form_data: updated,
    // Falta documento: guarda o que veio, mas não avança.
    current_section: missing.length > 0 ? 15 : nextSection,
  }).eq('id', app.id)

  if (toRemove.length) await sb.storage.from('application-documents').remove(toRemove)
  if (missing.length > 0) return { error: MISSING_ERROR, missing }

  return { success: true }
}

export async function gerarLinkReferencia(
  slug: string,
  applicationId: string,
  tipo: 'pastor' | 'amigo'
) {
  const sb = createAdminClient()

  const { data: app } = await sb
    .from('school_applications')
    .select('id, organization_id, status')
    .eq('id', applicationId)
    .single()

  if (!app) return { error: 'Aplicação não encontrada.' }
  if (!['enviado', 'em_analise', 'aprovado'].includes(app.status)) {
    return { error: 'Formulário ainda não foi enviado.' }
  }

  const { data: org } = await sb
    .from('organizations')
    .select('slug')
    .eq('id', app.organization_id)
    .single()

  if (!org || org.slug !== slug) return { error: 'Acesso negado.' }

  // Reutiliza a mesma referência se ainda pendente; se já foi respondida,
  // "gerar novo link" reabre a MESMA linha (não cria uma segunda) e limpa a
  // resposta anterior, já que o novo envio vai substituí-la.
  const { data: existing } = await sb
    .from('reference_forms')
    .select('id, token, status')
    .eq('school_application_id', applicationId)
    .eq('type', tipo)
    .maybeSingle()

  let token: string

  if (existing?.status === 'pendente') {
    token = existing.token
  } else if (existing) {
    const { randomBytes } = await import('node:crypto')
    token = randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    const { data: updated } = await sb
      .from('reference_forms')
      .update({ token, token_expires_at: expiresAt, status: 'pendente', form_data: null })
      .eq('id', existing.id)
      .select('token')
      .single()
    if (!updated) return { error: 'Não foi possível gerar o link.' }
    token = updated.token
  } else {
    const { data: created } = await sb
      .from('reference_forms')
      .insert({ school_application_id: applicationId, type: tipo })
      .select('token')
      .single()
    if (!created) return { error: 'Não foi possível gerar o link.' }
    token = created.token
  }

  const hdrs = await headers()
  const host = hdrs.get('host') ?? 'localhost:3000'
  const protocol = host.startsWith('localhost') ? 'http' : 'https'
  const url = `${protocol}://${host}/${slug}/referencia/${token}`

  return { url }
}
