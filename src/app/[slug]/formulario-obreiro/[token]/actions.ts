'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { seedDefaultBackgroundChecks } from '@/lib/background-checks/defaults'
import { completionContext, incompleteSections, missingFields } from '@/lib/staff/staffFormCompletion'
import { lodgingSkipReason } from '@/lib/staff/lodgingAnswer'
import { getReferenceContact } from '@/lib/staff/referenceContact'
import { getOrCreateReferenceForm, getPendingReferenceForm, buildReferenceUrl, getReferenceEmailContext } from '@/lib/staff/referenceForms'
import { isFriendReferenceRequired } from '@/lib/staff/friendReference'
import { basicImageSanity } from '@/lib/documents/basicImageSanity'
import { classifyDocument, type DocumentKind } from '@/lib/documents/classifyDocument'
import { sendImportWelcomeEmail } from '@/lib/email/sendImportWelcomeEmail'
import { generateDefaultPassword } from '@/lib/import-pessoas/password'
import { resolveOrCreateRoleId } from '@/lib/import-pessoas/roles'
import { getRequiredDocuments } from '@/lib/org-documents/pending'
import { getOrgDocDict } from '@/lib/i18n/orgDocuments'

const EDITABLE_SECTIONS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])

async function getEditableApplication(token: string, slug: string) {
  const sb = createAdminClient()

  const { data: app } = await sb
    .from('staff_applications')
    .select('id, organization_id, person_id, status, form_data, current_section, token_expires_at, pastor_reference_skip_reason, amigo_reference_skip_reason')
    .eq('token', token)
    .single()

  if (!app) return { error: 'Formulário não encontrado.' }
  if (app.status !== 'rascunho') return { error: 'Este formulário não pode mais ser editado.' }
  if (new Date(app.token_expires_at!) < new Date()) return { error: 'Este link expirou.' }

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
  const [{ data: profile }, orgRequiresFriend] = await Promise.all([
    app.person_id
      ? sb.from('staff_profiles').select('id').eq('person_id', app.person_id).eq('active', true).limit(1).maybeSingle()
      : Promise.resolve({ data: null }),
    isFriendReferenceRequired(sb, app.organization_id),
  ])
  return completionContext({
    isUpdatingExisting: !!profile, orgRequiresFriend, formData: app.form_data,
    pastorSkipped: !!app.pastor_reference_skip_reason, amigoSkipped: !!app.amigo_reference_skip_reason,
  })
}

// `nextSection` é a seção pra onde o usuário está indo AGORA (a seguinte, se
// clicou "Próxima seção"; a anterior, se clicou "Voltar") — current_section
// grava exatamente isso, sem "Math.max" pra não regredir. Um max ali parecia
// seguro (não perder progresso), mas quebrava justamente o caso de voltar
// pra revisar uma seção anterior: ao recarregar, a pessoa era jogada de
// volta pro ponto mais avançado já alcançado, não pra seção onde estava de
// fato — dando a falsa impressão de que seções intermediárias já preenchidas
// (quando na real ela só estava revisando uma anterior) continuavam ok.
export async function salvarSecaoObreiro(slug: string, token: string, section: number, data: Record<string, unknown>, nextSection: number) {
  if (!EDITABLE_SECTIONS.has(section)) return { error: 'Seção inválida.' }

  const result = await getEditableApplication(token, slug)
  if ('error' in result) return { error: result.error }

  const { app, sb } = result

  const existing = (app.form_data as Record<string, unknown>) ?? {}
  const updated = {
    ...existing,
    [`s${section}`]: data,
  }
  // Para a frente, só com a seção completa. O navegador já confere; aqui é a
  // trava que vale. Voltar guarda o que houver, sem cobrar.
  if (nextSection > section) {
    const missing = missingFields(section, updated, await getCompletionContext(sb, app))
    if (missing.length > 0) return { error: 'Preencha os campos obrigatórios desta seção.', missing }
  }

  await sb.from('staff_applications').update({
    form_data: updated,
    current_section: nextSection,
  }).eq('id', app.id)

  return { success: true }
}

// Etapa 11 (documentos para assinar): as assinaturas têm registro próprio
// (lib/org-documents), então navegar nela só guarda onde a pessoa está.
export async function irParaSecaoObreiro(slug: string, token: string, nextSection: number) {
  const result = await getEditableApplication(token, slug)
  if ('error' in result) return { error: result.error }
  const { app, sb } = result
  const [firstIncomplete] = incompleteSections(app.form_data, await getCompletionContext(sb, app))
  await sb.from('staff_applications')
    .update({ current_section: firstIncomplete ? Math.min(nextSection, firstIncomplete.section) : nextSection }).eq('id', app.id)
  return { success: true }
}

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
  doc_passaporte_opcional: 'passaporte',
  doc_certidao_casamento: 'certidao_casamento',
  doc_certidao_casamento_s10: 'certidao_casamento',
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Igual a salvarSecaoObreiro, mas pra seções que misturam campos de texto
// com upload de arquivo (03 — Família, quando casado: certidão de
// casamento; 10 — Documentos e Aceite Final): um File dentro de um
// FormData vira `{}` vazio se gravado direto como jsonb, então cada File
// precisa ser enviado pro Storage antes — só o metadado (path/name/tipo)
// vai pro form_data. Se a seção for reenviada sem escolher o arquivo de
// novo (voltar/avançar sem reselecionar), o metadado já salvo é mantido.
export async function salvarSecaoObreiroComArquivos(slug: string, token: string, section: number, formData: FormData, nextSection: number) {
  if (!EDITABLE_SECTIONS.has(section)) return { error: 'Seção inválida.' }

  const result = await getEditableApplication(token, slug)
  if ('error' in result) return { error: result.error }

  const { app, sb } = result

  const existing = (app.form_data as Record<string, unknown>) ?? {}
  const existingSection = (existing[`s${section}`] as Record<string, unknown>) ?? {}
  const updatedSection: Record<string, unknown> = { ...existingSection }
  const toRemove: string[] = []
  const removedKeys = new Set<string>()
  const uploadedKeys = new Set<string>()

  for (const [key, value] of formData.entries()) {
    // Campo oculto marcado pelo botão "excluir" de um arquivo já salvo (ver
    // FileInputField) — tratado depois do loop, pra saber se esse mesmo
    // envio também trouxe um arquivo novo pra essa chave (aí é troca, não
    // exclusão: o upload abaixo já cuida de remover o antigo).
    if (key.startsWith('remove_') && value === '1') {
      removedKeys.add(key.slice('remove_'.length))
      continue
    }
    if (value instanceof File) {
      if (value.size === 0) continue
      if (!DOCUMENT_TYPES[value.type]) return { error: `Envie imagens (JPG, PNG ou WebP) ou PDF em "${key}".` }
      if (value.size > 10 * 1024 * 1024) return { error: 'Cada arquivo deve ter no máximo 10 MB.' }
      // Miniatura gerada pelo próprio formulário (FileInputField compress) para
      // a visualização rápida: pequena de propósito, então não passa pela
      // checagem de tamanho mínimo das fotos de documento. Fora do esperado,
      // é só ignorada (o documento em si segue).
      const isThumb = key.endsWith('_miniatura')
      if (isThumb && (value.size > 400 * 1024 || !value.type.startsWith('image/'))) continue

      const fileBuffer = Buffer.from(await value.arrayBuffer())
      const sanity = isThumb ? { valid: true as const, reason: undefined } : await basicImageSanity(fileBuffer, value.type)
      if (!sanity.valid) return { error: sanity.reason }
      const kind = DOCUMENT_KIND_BY_KEY[key]
      if (kind) {
        const classification = await classifyDocument(fileBuffer, value.type, kind)
        if (!classification.valid) return { error: classification.reason ?? `A imagem enviada não parece ser o documento pedido ("${key}").` }
      }

      const path = `${app.organization_id}/${app.id}/${key}-${Date.now()}.${DOCUMENT_TYPES[value.type]}`
      const { error: uploadError } = await sb.storage.from('staff-application-documents').upload(path, fileBuffer, {
        contentType: value.type,
        upsert: false,
      })
      if (uploadError) return { error: `Não foi possível enviar "${key}". Tente novamente.` }

      const previous = existingSection[key] as { path?: string } | undefined
      updatedSection[key] = { path, name: value.name, type: value.type, size: value.size, uploaded_at: new Date().toISOString() }
      uploadedKeys.add(key)
      if (previous?.path) toRemove.push(previous.path)
    } else if (typeof value === 'string') {
      updatedSection[key] = value
    }
  }

  for (const key of removedKeys) {
    if (uploadedKeys.has(key)) continue
    const previous = existingSection[key] as { path?: string } | undefined
    if (previous?.path) toRemove.push(previous.path)
    delete updatedSection[key]
  }

  const updated = { ...existing, [`s${section}`]: updatedSection }
  const missing = nextSection > section ? missingFields(section, updated, await getCompletionContext(sb, app)) : []
  await sb.from('staff_applications').update({
    form_data: updated,
    // Seção incompleta: guarda o que veio (inclusive arquivos), mas não avança.
    current_section: missing.length > 0 ? section : nextSection,
  }).eq('id', app.id)

  if (toRemove.length) await sb.storage.from('staff-application-documents').remove(toRemove)
  if (missing.length > 0) return { error: 'Preencha os campos obrigatórios desta seção.', missing }

  return { success: true }
}

export async function enviarFormularioObreiro(slug: string, token: string): Promise<
  { error: string; section?: number; incomplete?: boolean } | { success: true; credentials?: { email: string; password: string } }
> {
  const result = await getEditableApplication(token, slug)
  if ('error' in result) return { error: result.error ?? 'Erro desconhecido.' }

  const { app, sb } = result

  const { data: appFull } = await sb
    .from('staff_applications')
    .select('interest_form_id, ministry_id, school_id, organization_id, person_id, form_data, pastor_reference_skip_reason, amigo_reference_skip_reason, hospedagem_skip_reason')
    .eq('id', app.id)
    .single()

  // Nenhum caminho abaixo aceita formulário com seção por concluir: a pessoa
  // volta para a primeira que falta.
  const [firstIncomplete] = incompleteSections(app.form_data, await getCompletionContext(sb, app))
  if (firstIncomplete) {
    await sb.from('staff_applications').update({ current_section: firstIncomplete.section }).eq('id', app.id)
    return { error: 'Falta completar uma seção do formulário.', section: firstIncomplete.section, incomplete: true }
  }

  // Documentos da instituição: todos assinados (ou com conversa pedida ao DH)
  // antes de qualquer caminho abaixo, inclusive o de quem já é obreiro.
  const documents = await getRequiredDocuments(sb, {
    organizationId: app.organization_id, audiences: ['obreiro'], personIds: [appFull?.person_id], staffApplicationId: app.id,
  })
  if (documents.some(doc => doc.status === 'pendente')) {
    const lang = ((app.form_data as Record<string, Record<string, unknown>> | null)?.prefill?.idioma as string | undefined) ?? 'pt'
    return { error: getOrgDocDict(lang).missing_error, section: 11 }
  }

  // Obreiro importado sem email (staff_profiles já ativo desde o import,
  // só faltava esse dado): não é candidatura nova, então pula toda a esteira
  // de aprovação (sem referência, sem background_checks) e já cria o login
  // aqui, mostrando as credenciais pra pessoa na hora.
  const { data: staffProfile } = appFull?.person_id
    ? await sb.from('staff_profiles').select('active, user_id').eq('person_id', appFull.person_id).maybeSingle()
    : { data: null }

  if (staffProfile?.active && !staffProfile.user_id && appFull?.person_id) {
    return finalizarCadastroObreiroImportado(
      sb, slug, app.id, appFull.organization_id, appFull.person_id,
      (app.form_data as Record<string, Record<string, string>>) ?? {},
    )
  }

  // Já é obreiro ativo com login de verdade (não candidatura nova — só
  // confirmando/atualizando cadastro, ver CadastroIncompletoAlert/
  // isUpdatingExisting). Sem esteira de aprovação: o pastor já deu
  // referência quando essa pessoa entrou, não faz sentido pedir de novo, e
  // "em_analise" ficaria errado pra alguém que já está aprovado e ativo.
  if (staffProfile?.active && staffProfile.user_id) {
    await sb.from('staff_applications')
      .update({ status: 'aprovado', reviewed_at: new Date().toISOString() })
      .eq('id', app.id)
    return { success: true }
  }

  // Readmissão: endereço e documentos recuperados do último cadastro
  // precisam ter sido revisados (confirmação nas seções 2 e 10).
  const submitted = (appFull?.form_data as Record<string, Record<string, unknown>> | null) ?? {}
  const readm = submitted.prefill?.readmissao as { documentos?: string[] } | undefined
  if (readm && (submitted.s2?.readm_endereco_revisado !== 'sim'
    || (readm.documentos?.length && submitted.s10?.readm_documentos_revisados !== 'sim'))) {
    const { getStaffFormDict, normalizeStaffLang } = await import('@/lib/i18n/staff-forms')
    const lang = normalizeStaffLang((submitted.prefill?.idioma as string | undefined) ?? 'pt')
    return { error: getStaffFormDict(lang).readmission.review_required_error }
  }

  // Amigo obrigatório (se a instituição pede): cobre rascunho que passou da
  // seção 4 antes de o campo existir.
  const friendRequired = await isFriendReferenceRequired(sb, app.organization_id)
  if (friendRequired && !appFull?.amigo_reference_skip_reason && !getReferenceContact(submitted, 'amigo').swap && !(String(submitted.s4?.amigo_nome ?? '').trim() && EMAIL_RE.test(String(submitted.s4?.amigo_email ?? '').trim()))) {
    const { getStaffFormDict, normalizeStaffLang } = await import('@/lib/i18n/staff-forms')
    const lang = normalizeStaffLang((submitted.prefill?.idioma as string | undefined) ?? 'pt')
    return { error: getStaffFormDict(lang).s4.amigo_missing_error, section: 4 }
  }

  // Vai direto para 'em_analise' — a partir do envio do formulário definitivo,
  // o acompanhamento é do DH (o líder passa a só visualizar), conforme
  // FLUXO_INSCRICAO_OBREIROS.md fase 3. Não precisa de um "enviar ao DH" manual.
  // Não vai se hospedar na base: a etapa de hospedagem já chega resolvida, a
  // menos que o DH tenha decidido antes ou já pedido quarto à hospitalidade.
  const now = new Date().toISOString()
  let lodgingSkip = appFull && !appFull.hospedagem_skip_reason ? lodgingSkipReason(submitted.s6) : null
  if (lodgingSkip) {
    const { data: requests, error } = await sb.from('service_requests').select('id')
      .eq('staff_application_id', app.id).eq('request_type', 'hospedagem_obreiro').limit(1)
    if (error || requests.length > 0) lodgingSkip = null
  }
  await sb.from('staff_applications')
    .update({
      status: 'em_analise', reviewed_at: now,
      ...(lodgingSkip ? { hospedagem_skip_reason: lodgingSkip, hospedagem_skipped_at: now } : {}),
    })
    .eq('id', app.id)

  if (appFull?.interest_form_id) {
    await sb.from('staff_interest_forms')
      .update({ status: 'em_analise' })
      .eq('id', appFull.interest_form_id)
  }

  // Pré-popula a checklist padrão de verificação de antecedentes (varia por
  // nacionalidade), pra já chegar pronta pro DH conferir. Falha aqui não
  // pode travar o envio do candidato: o DH também cria a lista pelo card.
  const formSections = app.form_data as Record<string, Record<string, string>> ?? {}
  if (appFull) {
    try {
      await seedDefaultBackgroundChecks(sb, { id: app.id, organization_id: appFull.organization_id, person_id: appFull.person_id, form_data: appFull.form_data })
    } catch { /* já registrado no log pelo helper */ }
  }

  await enviarPedidosDeReferencia(sb, slug, app.id, app.organization_id, appFull ?? null, formSections, friendRequired)

  // Passagens por outras instituições do SISGO pelo CPF (com o consentimento
  // da seção 10) + duplicado na própria instituição — ver crossOrgHistory.ts.
  const { checkOnSubmit } = await import('@/lib/people/crossOrgHistory')
  await checkOnSubmit({
    organizationId: app.organization_id, applicationType: 'obreiro', applicationId: app.id,
    personId: appFull?.person_id ?? null, formData: app.form_data, slug,
  })

  return { success: true }
}

// Só pro caso de obreiro importado sem email completando o próprio cadastro
// (ver enviarFormularioObreiro acima) — a pessoa já é obreiro ativo de
// verdade, então aqui só falta criar o login e devolver a senha pra tela
// mostrar na hora, sem passar pela fila de aprovação/DH.
async function finalizarCadastroObreiroImportado(
  sb: ReturnType<typeof createAdminClient>,
  slug: string,
  applicationId: string,
  organizationId: string,
  personId: string,
  formData: Record<string, Record<string, string>>,
): Promise<{ error: string } | { success: true; credentials: { email: string; password: string } }> {
  const email = (formData.s1?.email ?? '').trim().toLowerCase()
  const nome = (formData.s2?.nome ?? '').trim()

  if (!email || !EMAIL_RE.test(email)) {
    return { error: 'Informe um email válido na primeira seção antes de enviar.' }
  }

  const { data: { users } } = await sb.auth.admin.listUsers({ perPage: 1000 })
  let userId = users.find(u => u.email?.toLowerCase() === email)?.id
  const password = generateDefaultPassword(nome || 'obreiro')

  if (!userId) {
    const { data: created, error } = await sb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: nome, must_change_password: true },
    })
    if (error || !created.user) return { error: error?.message ?? 'Não foi possível criar o login.' }
    userId = created.user.id
  }

  // Mesmo sinal usado no import pra saber se o destino era ministério (nesse
  // caso o ministry_members já foi criado lá, mesmo sem login) ou escola.
  const { data: activeMembership } = await sb.from('ministry_members')
    .select('id').eq('person_id', personId).eq('active', true).maybeSingle()
  const roleName = activeMembership ? 'obreiro_ministerio' : 'obreiro_eted'
  const roleId = await resolveOrCreateRoleId(sb, roleName)

  const { data: existingOrgUser } = await sb.from('organization_users')
    .select('id').eq('organization_id', organizationId).eq('user_id', userId).maybeSingle()
  if (existingOrgUser) {
    await sb.from('organization_users').update({ role_id: roleId, active: true, updated_at: new Date().toISOString() }).eq('id', existingOrgUser.id)
  } else {
    await sb.from('organization_users').insert({ organization_id: organizationId, user_id: userId, role_id: roleId, active: true })
  }

  await sb.from('staff_profiles').update({ user_id: userId, accepted_at: new Date().toISOString() }).eq('person_id', personId)
  if (nome) await sb.from('people').update({ full_name: nome }).eq('id', personId)

  const { data: existingEmailContact } = await sb.from('person_contacts')
    .select('id').eq('person_id', personId).eq('type', 'email').maybeSingle()
  if (existingEmailContact) {
    await sb.from('person_contacts').update({ value: email, is_primary: true }).eq('id', existingEmailContact.id)
  } else {
    await sb.from('person_contacts').insert({ person_id: personId, type: 'email', value: email, is_primary: true })
  }

  await sb.from('staff_applications')
    .update({ status: 'aprovado', reviewed_at: new Date().toISOString() })
    .eq('id', applicationId)

  const { data: org } = await sb.from('organizations').select('name').eq('id', organizationId).maybeSingle()
  await sendImportWelcomeEmail({
    to: email,
    candidateName: nome || 'Obreiro',
    organizationId,
    organizationName: org?.name ?? '',
    password,
    loginUrl: `https://www.sisgomission.com/${slug}`,
  }).catch(() => {})

  return { success: true, credentials: { email, password } }
}

async function enviarPedidosDeReferencia(
  sb: ReturnType<typeof createAdminClient>,
  slug: string,
  staffApplicationId: string,
  organizationId: string,
  appFull: {
    ministry_id: string | null; school_id: string | null
    pastor_reference_skip_reason: string | null; amigo_reference_skip_reason: string | null
  } | null,
  formData: Record<string, Record<string, string>>,
  friendRequired: boolean,
) {
  const { contextLabel, replyTo } = await getReferenceEmailContext(sb, organizationId, appFull)
  const candidateName = formData.s2?.nome || 'Obreiro'
  const { sendReferenceRequestEmail } = await import('@/lib/email/sendReferenceRequestEmail')

  // Se o DH já trocou quem responde durante o rascunho, o pedido já saiu para a
  // pessoa certa. E uma resposta que já chegou nunca é reaberta aqui.
  const pastor = getReferenceContact(formData, 'pastor')
  // Etapa pulada pelo DH também não gera pedido.
  if (pastor.email && !pastor.swap && !appFull?.pastor_reference_skip_reason) {
    const ref = await getPendingReferenceForm(sb, staffApplicationId, 'pastor')
    if ('token' in ref) {
      const url = await buildReferenceUrl(slug, ref.token)
      await sendReferenceRequestEmail({
        to: pastor.email,
        recommenderRole: 'pastor',
        candidateName,
        contextLabel,
        formUrl: url,
        expiresAt: ref.expiresAt,
        replyTo,
        organizationId,
      }).catch(() => {})
    }
  }

  const amigo = getReferenceContact(formData, 'amigo')
  if (friendRequired && amigo.email && !amigo.swap && !appFull?.amigo_reference_skip_reason) {
    const ref = await getPendingReferenceForm(sb, staffApplicationId, 'amigo')
    if ('token' in ref) {
      await sendReferenceRequestEmail({
        to: amigo.email,
        recommenderRole: 'amigo',
        candidateName,
        contextLabel,
        formUrl: await buildReferenceUrl(slug, ref.token),
        expiresAt: ref.expiresAt,
        replyTo,
        organizationId,
      }).catch(() => {})
    }
  }

  const s5 = formData.s5
  const liderancaEmail = s5?.experiencia_recente_tipo === 'escola'
    ? s5?.escola_lider_email
    : s5?.experiencia_recente_tipo === 'missao'
      ? s5?.missao_lider_email
      : undefined
  if (liderancaEmail) {
    const ref = await getOrCreateReferenceForm(sb, staffApplicationId, 'lideranca_experiencia')
    if (ref.token) {
      const url = await buildReferenceUrl(slug, ref.token)
      const experienceLabel = s5.experiencia_recente_tipo === 'escola' ? (s5.escola_nome || contextLabel) : (s5.missao_organizacao || contextLabel)
      await sendReferenceRequestEmail({
        to: liderancaEmail,
        recommenderRole: 'lideranca_experiencia',
        candidateName,
        contextLabel: experienceLabel,
        formUrl: url,
        expiresAt: ref.expiresAt,
        replyTo,
        organizationId,
      }).catch(() => {})
    }
  }

  // Candidato menor de idade: em vez de "declaro que sou maior de 18 anos",
  // a Seção 10 pede o contato do responsável — a autorização de verdade
  // acontece aqui, com o responsável confirmando num link próprio (mesma
  // infra de reference_forms usada pra pastor/liderança), não só um
  // contato coletado e arquivado.
  const s10 = formData.s10
  if (isMinorByBirthDate(formData.s2?.data_nascimento) && s10?.responsavel_email) {
    const ref = await getOrCreateReferenceForm(sb, staffApplicationId, 'responsavel')
    if (ref.token) {
      const url = await buildReferenceUrl(slug, ref.token)
      await sendReferenceRequestEmail({
        to: s10.responsavel_email,
        recommenderRole: 'responsavel',
        candidateName,
        contextLabel,
        formUrl: url,
        expiresAt: ref.expiresAt,
        replyTo,
        organizationId,
      }).catch(() => {})
    }
  }
}

function isMinorByBirthDate(dateStr?: string): boolean {
  if (!dateStr) return false
  const then = new Date(dateStr + 'T00:00:00')
  if (Number.isNaN(then.getTime())) return false
  const now = new Date()
  let years = now.getFullYear() - then.getFullYear()
  const beforeAnniversary = now.getMonth() < then.getMonth() ||
    (now.getMonth() === then.getMonth() && now.getDate() < then.getDate())
  if (beforeAnniversary) years -= 1
  return years >= 0 && years < 18
}

export async function gerarLinkReferenciaObreiro(
  slug: string,
  staffApplicationId: string,
  tipo: 'pastor' | 'amigo' | 'lideranca_experiencia'
) {
  const sb = createAdminClient()

  const { data: app } = await sb
    .from('staff_applications')
    .select('id, organization_id, status')
    .eq('id', staffApplicationId)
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

  const result = await getOrCreateReferenceForm(sb, staffApplicationId, tipo)
  if (!result.token) return { error: result.error ?? 'Não foi possível gerar o link.' }

  const url = await buildReferenceUrl(slug, result.token)
  return { url }
}
