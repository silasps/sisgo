import type { createAdminClient } from '@/lib/supabase/admin'
import { isRegistrationOpen } from '@/lib/students/classCapacity'
import {
  eventMembers, personChoices, priceForFormData, readEventData, usesPackages,
  type EventFormConfig, type EventFormData, type EventMember,
} from '@/lib/school/eventForm'
import { eventCapacityIssue, findEventDuplicates, loadEventFormContext } from '@/lib/school/eventFormServer'
import { findOrCreatePerson, findOrCreatePersonFromApplication } from '@/lib/people/findOrCreatePerson'
import { automaticPaymentReady, type SchoolPaymentRow } from '@/lib/school/eventPayments'
import { applyFamilyLinks, validateFamilyLinks } from '@/lib/events/familyLink'

type AdminClient = ReturnType<typeof createAdminClient>

/** Campos da school_applications que o envio usa (getEditableSchoolApplication ou o webhook). */
export type SubmittableApplication = {
  id: string
  organization_id: string
  school_id: string
  status: string
  form_data: unknown
  class_id: string | null
}

export type SubmitEventResult = { error: string } | { success: true; names: string[] }

function memberFormData(params: {
  member: EventMember
  responsibleApplicationId: string
  responsibleName: string
  responsible: Record<string, unknown>
  config: EventFormConfig
  waitlisted: boolean
}): Record<string, unknown> {
  const { member, responsible, config } = params
  const rs4 = (responsible.s4 as Record<string, string> | undefined) ?? {}
  const rs5 = (responsible.s5 as Record<string, string> | undefined) ?? {}
  const rev = readEventData(responsible)
  // Com pacotes, cada familiar tem o seu (e só se hospeda se o pacote dele tiver hospedagem).
  const own = usesPackages(config) ? personChoices(config, responsible).find(p => p.key === member.key) : undefined
  const lodges = own ? !!own.pkg?.lodging : rev?.hospedagem === 'com'
  return {
    s1: { nome: member.nome },
    s4: {
      data_chegada: lodges ? rs4.data_chegada ?? '' : '',
      horario_chegada: lodges ? rs4.horario_chegada ?? '' : '',
      data_saida: lodges ? rs4.data_saida ?? '' : '',
      horario_saida: lodges ? rs4.horario_saida ?? '' : '',
      meio_transporte: rs4.meio_transporte ?? '',
      base_origem: rs4.base_origem ?? '',
    },
    s5: {
      email: member.email ?? '',
      celular: member.celular ?? '',
      cpf: member.cpf ?? '',
      data_nascimento: member.data_nascimento,
      sexo: member.sexo,
      cidade: rs5.cidade ?? '',
      estado: rs5.estado ?? '',
      emergencia_nome: rs5.emergencia_nome ?? '',
      emergencia_parentesco: rs5.emergencia_parentesco ?? '',
      emergencia_telefone: rs5.emergencia_telefone ?? '',
      ...(member.parentesco === 'conjuge' ? { estado_civil: 'casado', conjuge_nome: params.responsibleName } : {}),
    },
    s12: {
      alergias: member.alergias ?? '',
      restricao_alimentar: member.restricao_alimentar ?? '',
      usa_medicamento: member.medicamento ? 'sim' : 'não',
      med_nome: member.medicamento ?? '',
      saude_geral: member.condicao ?? '',
    },
    ev: {
      v: 1,
      hospedagem: own ? (lodges ? 'com' : 'sem') : rev?.hospedagem,
      membro: { responsavel_application_id: params.responsibleApplicationId, responsavel_nome: params.responsibleName, parentesco: member.parentesco },
      ...(own?.pkg && own.choice ? {
        pacote: {
          id: own.pkg.id,
          titulo: own.pkg.title,
          hospedagem: own.pkg.lodging,
          ...(own.choice.dias?.length ? { dias: own.choice.dias } : {}),
          ...(own.choice.adicionais?.length ? { adicionais: own.choice.adicionais.map(id => config.adicionais.find(a => a.id === id)?.title ?? id) } : {}),
        },
      } : {}),
      ...(params.waitlisted ? { lista_espera: { desde: new Date().toISOString() } } : {}),
    } satisfies EventFormData,
  }
}

// Envio da inscrição do formulário de evento. Com família, cada familiar
// vira uma school_applications própria (+ pré-inscrição "em análise", pra
// aparecer numa linha separada em Inscrições), todas com group_id = id da
// inscrição do responsável. Fora de 'use server' de propósito: o webhook do
// Pix chama com `paid`, e isso não pode virar uma action chamável do navegador.
export async function submitEventApplication(
  sb: AdminClient,
  app: SubmittableApplication,
  slug: string,
  paid: SchoolPaymentRow | null = null,
): Promise<SubmitEventResult> {

  // Pagamento automático já confirmado: conclui mesmo se o prazo ou as vagas
  // mudaram depois de pagar (a organização resolve o excedente) — nunca
  // deixa uma inscrição paga sem enviar.
  if (app.class_id && !paid) {
    const { data: turma } = await sb.from('school_classes').select('registrations_open, registration_deadline').eq('id', app.class_id).maybeSingle()
    if (turma && !isRegistrationOpen(turma)) return { error: 'O prazo de inscrição deste evento já encerrou.' }
  }

  const ctx = await loadEventFormContext(sb, app.school_id, app.class_id)
  if (!ctx?.config) return { error: 'Formulário não encontrado.' }

  const formData = (app.form_data as Record<string, unknown>) ?? {}
  const s1 = (formData.s1 as Record<string, string> | undefined) ?? {}
  const s5 = (formData.s5 as Record<string, string> | undefined) ?? {}
  const ev = readEventData(formData)
  if (!s1.nome?.trim() || !s5.email?.trim()) return { error: 'Preencha seus dados antes de enviar.' }
  if (ev?.aceite_termos !== 'sim') return { error: 'Confirme os termos do evento antes de enviar.' }
  const members = eventMembers(ev)

  // Vaga esgotada: com lista de espera ligada e a pessoa de acordo, envia na
  // lista (não ocupa vaga nem paga); senão, não envia.
  let waitlisted = false
  if (!paid) {
    const issue = await eventCapacityIssue(sb, app, ctx.config)
    if (issue) {
      if (issue.full && ctx.config.waitlist && ev?.aceita_espera === 'sim') waitlisted = true
      else return { error: issue.message }
    }
  }
  // Quem já tinha inscrição própria e foi vinculado: a vaga dele vem junto.
  // Na lista de espera não dá (ele perderia a vaga que já tem).
  const linkedMembers = members.filter(m => m.vinculo)
  if (linkedMembers.length && app.class_id) {
    if (waitlisted) return { error: 'Com a inscrição na lista de espera não dá para vincular quem já tem inscrição própria. Remova a pessoa vinculada ou fale com a organização.' }
    if (!paid) {
      const linkError = await validateFamilyLinks(sb, { classId: app.class_id, responsibleApplicationId: app.id, ev })
      if (linkError) return { error: linkError }
    }
  }
  if (usesPackages(ctx.config) && personChoices(ctx.config, formData).some(p => !p.vinculada && !p.pkg)) {
    return { error: 'Escolha o pacote de cada pessoa antes de enviar.' }
  }
  if (usesPackages(ctx.config) && personChoices(ctx.config, formData).some(p => !p.vinculada && p.pkg?.unit === 'dia' && !(p.choice?.dias?.length))) {
    return { error: 'Escolha os dias de cada pessoa no pacote por dia.' }
  }

  if (app.class_id && !paid) {
    const conflicts = await findEventDuplicates(sb, {
      classId: app.class_id,
      excludeApplicationId: app.id,
      people: [
        { nome: s1.nome, cpf: s5.cpf, email: s5.email, data_nascimento: s5.data_nascimento },
        ...members.map(m => ({ nome: m.nome, cpf: m.cpf, email: m.email, data_nascimento: m.data_nascimento, linked_application_id: m.vinculo?.application_id ?? null })),
      ],
    })
    if (conflicts.length) {
      return { error: `Já inscrito(s) neste evento: ${conflicts.map(c => `${c.nome} (inscrição de ${c.por})`).join(', ')}.` }
    }
  }

  const price = priceForFormData(ctx.config, ctx.pricing, formData)
  const automatic = !waitlisted && price.total > 0 && await automaticPaymentReady(sb, app.organization_id, app.school_id, ctx.config)
  if (automatic && !paid) return { error: 'Conclua o pagamento pelo Pix para enviar a inscrição.' }
  const receiptRequired = !waitlisted && !automatic && price.total > 0 && (!!ctx.pix || !!ctx.paymentInfo)
  if (receiptRequired && !(formData.payment_receipt as { path?: string } | undefined)?.path) {
    return { error: 'Anexe o comprovante de pagamento para concluir a inscrição.' }
  }

  const responsibleName = s1.nome.trim()
  const person = await findOrCreatePersonFromApplication(sb, app.organization_id, formData)
  const finalFormData = {
    ...formData,
    ev: {
      ...(ev ?? { v: 1 }),
      valor: { total: price.total, lines: price.lines, nights: price.nights },
      lista_espera: waitlisted ? { desde: new Date().toISOString() } : null,
      ...(paid ? { pagamento: { modo: 'automatico' as const, valor: Number(paid.amount), pago_em: paid.paid_at ?? new Date().toISOString(), cobranca_id: paid.id } } : {}),
    },
  }

  // .eq('status', 'rascunho') + select = trava: o webhook e a tela do Pix
  // podem concluir ao mesmo tempo; só um cria pré-inscrição e familiares.
  const { data: locked, error: updateError } = await sb.from('school_applications').update({
    status: 'enviado',
    form_data: finalFormData,
    person_id: person?.personId ?? null,
    group_id: members.length ? app.id : null,
    group_role: members.length ? 'responsavel' : null,
  }).eq('id', app.id).eq('status', 'rascunho').select('id')
  if (updateError) return { error: 'Não foi possível enviar a inscrição. Tente de novo.' }
  if (!locked?.length) return { success: true as const, names: [responsibleName, ...members.map(m => m.nome)] }

  if (person && app.class_id) {
    const { data: interestForm } = await sb.from('school_interest_forms').insert({
      organization_id: app.organization_id,
      school_id: app.school_id,
      class_id: app.class_id,
      person_id: person.personId,
      full_name: person.fullName,
      email: s5.email.trim().toLowerCase(),
      phone: (s5.celular ?? '').trim() || null,
      status: 'em_analise',
    }).select('id').single()
    if (interestForm) await sb.from('school_applications').update({ interest_form_id: interestForm.id }).eq('id', app.id)
  }

  // Familiares: e-mail/celular iguais aos do responsável não servem pra
  // reconhecer a pessoa (cônjuge que divide o e-mail viraria o próprio
  // responsável) — aí só CPF, ou cadastro novo.
  const respEmail = s5.email.trim().toLowerCase()
  const respPhoneDigits = (s5.celular ?? '').replace(/\D/g, '')
  for (const member of members) {
    if (member.vinculo) continue
    const ownEmail = member.email && member.email !== respEmail ? member.email : null
    const ownPhone = member.celular && member.celular.replace(/\D/g, '') !== respPhoneDigits ? member.celular : null
    const memberPerson = await findOrCreatePerson(sb, {
      organizationId: app.organization_id,
      fullName: member.nome,
      email: ownEmail,
      phone: ownPhone,
      cpf: member.cpf,
      birthDate: member.data_nascimento,
      gender: member.sexo,
    })
    const { data: memberApp } = await sb.from('school_applications').insert({
      organization_id: app.organization_id,
      school_id: app.school_id,
      class_id: app.class_id,
      status: 'enviado',
      current_section: 99,
      person_id: memberPerson?.personId ?? null,
      group_id: app.id,
      group_role: member.parentesco,
      form_data: memberFormData({ member, responsibleApplicationId: app.id, responsibleName, responsible: formData, config: ctx.config, waitlisted }),
    }).select('id').single()
    if (!memberApp || !memberPerson || !app.class_id) continue
    const { data: memberInterest } = await sb.from('school_interest_forms').insert({
      organization_id: app.organization_id,
      school_id: app.school_id,
      class_id: app.class_id,
      person_id: memberPerson.personId,
      full_name: member.nome,
      email: ownEmail ?? '',
      phone: ownPhone,
      status: 'em_analise',
    }).select('id').single()
    if (memberInterest) await sb.from('school_applications').update({ interest_form_id: memberInterest.id }).eq('id', memberApp.id)
  }

  // Confirmação por e-mail (nunca bloqueia o envio — falha só vai pro email_logs).
  // Responder para: e-mail do evento; sem ele, o da base.
  const { data: orgRow } = await sb.from('organizations').select('name, email').eq('id', app.organization_id).single()
  const replyTo = ctx.school.contact_email || orgRow?.email || null

  if (linkedMembers.length) {
    await applyFamilyLinks(sb, {
      organizationId: app.organization_id,
      responsibleApplicationId: app.id,
      responsibleName,
      ev,
      eventName: ctx.turma?.name || ctx.school.name,
      contactLine: [replyTo, ctx.school.contact_phone].filter(Boolean).join(' · ') || null,
      familyLodging: (() => {
        const s4 = ((finalFormData as Record<string, unknown>).s4 as Record<string, string> | undefined) ?? {}
        return { categoria: s4.categoria_hospedagem ?? null, chegada: s4.data_chegada ?? null, saida: s4.data_saida ?? null }
      })(),
    })
  }
  if (replyTo) {
    const eventInfoPdf = ctx.school.form_config?.event_info_pdf
    const eventInfoPdfUrl = eventInfoPdf?.path
      ? sb.storage.from('school-event-info').getPublicUrl(eventInfoPdf.path).data.publicUrl
      : null
    const { sendApplicationReceivedEmail } = await import('@/lib/email/sendApplicationReceivedEmail')
    await sendApplicationReceivedEmail({
      to: respEmail,
      candidateName: responsibleName,
      organizationName: orgRow?.name ?? '',
      schoolName: ctx.school.name,
      className: ctx.turma?.name ?? '',
      replyTo,
      contactPhone: ctx.school.contact_phone,
      waitlist: waitlisted,
      organizationId: app.organization_id,
      schoolId: app.school_id,
      eventInfo: ctx.school.form_config?.event_info ?? null,
      eventInfoPdfUrl,
      language: ev?.lang ?? null,
      participants: [responsibleName, ...members.map(m => m.nome)],
    }).catch(() => {})
  }

  // Passagens por outras instituições pelo CPF + duplicado na própria (crossOrgHistory).
  const { checkOnSubmit } = await import('@/lib/people/crossOrgHistory')
  await checkOnSubmit({
    organizationId: app.organization_id, applicationType: 'aluno', applicationId: app.id,
    personId: person?.personId ?? null, formData: finalFormData, slug,
  }).catch(() => {})

  return { success: true as const, names: [responsibleName, ...members.map(m => m.nome)] }
}
