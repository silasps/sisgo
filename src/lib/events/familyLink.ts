import type { createAdminClient } from '@/lib/supabase/admin'
import { applyEventDerived, linkNeedsLodgingChoice, memberLodgesWithFamily, readEventData, type EventFormData, type EventMember } from '@/lib/school/eventForm'
import { isLinkableApplication, loadEventFormContext } from '@/lib/school/eventFormServer'
import { alertHospitalityLodgingChange, closeOpenLodgingChangeAlert, formatStay, lodgingCategoryLabel } from '@/lib/events/lodgingAlerts'

type Db = ReturnType<typeof createAdminClient>

// Vincular à família quem já tinha inscrição própria no evento (ex.: o filho
// se inscreveu sozinho e depois o pai inscreve a família e inclui o filho).
// A inscrição própria continua valendo — com o pagamento e o ingresso dela —
// e só passa a fazer parte do grupo: group_id = inscrição do responsável e
// ev.membro.vinculada. Assim ela para de contar vaga sozinha (a família conta
// por ela) e aparece junto da família em Inscrições, no ingresso e na hospedagem.

type LinkedRow = {
  id: string; class_id: string | null; organization_id: string; status: string
  group_id: string | null; group_role: string | null
  form_data: Record<string, unknown> | null
  school_interest_forms: { status: string } | null
}

const ACTIVE = ['enviado', 'em_analise', 'aprovado']

function linkedMembers(ev: EventFormData | null | undefined): EventMember[] {
  return ev?.modo === 'familia' ? (ev.familia ?? []).filter(m => m.vinculo?.application_id) : []
}

/** Confere no envio se cada vínculo ainda vale (mesma turma, ativa, sozinha, mesmo CPF e nascimento). */
export async function validateFamilyLinks(db: Db, params: { classId: string; responsibleApplicationId: string; ev: EventFormData | null | undefined }): Promise<string | null> {
  const members = linkedMembers(params.ev)
  if (!members.length) return null
  const { data } = await db.from('school_applications')
    .select('id, class_id, organization_id, status, group_id, group_role, form_data, school_interest_forms(status)')
    .in('id', members.map(m => m.vinculo!.application_id))
  const rows = new Map(((data ?? []) as unknown as LinkedRow[]).map(r => [r.id, r]))
  for (const member of members) {
    const row = rows.get(member.vinculo!.application_id)
    const s5 = (row?.form_data?.s5 as Record<string, string> | undefined) ?? {}
    const ok = !!row && row.id !== params.responsibleApplicationId && row.class_id === params.classId && ACTIVE.includes(row.status)
      && !['descartado', 'excluido'].includes(row.school_interest_forms?.status ?? '')
      && isLinkableApplication(row)
      && (s5.cpf ?? '').replace(/\D/g, '') === (member.cpf ?? '').replace(/\D/g, '')
      && (s5.data_nascimento ?? '').slice(0, 10) === (member.data_nascimento ?? '').slice(0, 10)
    if (!ok) return `Não foi possível vincular a inscrição de ${member.nome}. Volte à etapa "Quem vem com você", remova e adicione de novo.`
    if (linkNeedsLodgingChoice(member) && typeof member.vinculo!.junto !== 'boolean') {
      return `Volte à etapa "Quem vem com você" e escolha onde ${member.nome} vai se hospedar.`
    }
  }
  return null
}

const RELATION_LABEL: Record<string, string> = { conjuge: 'cônjuge', filho: 'filho(a)', dependente: 'dependente' }

/** Depois do envio: põe as inscrições próprias no grupo da família e avisa cada pessoa por e-mail. Devolve os ids vinculados. */
export async function applyFamilyLinks(db: Db, params: {
  organizationId: string
  responsibleApplicationId: string
  responsibleName: string
  ev: EventFormData | null | undefined
  eventName: string
  contactLine?: string | null
  /** Acomodação e datas da família (s4 do responsável) — vão no aviso à hospitalidade. */
  familyLodging?: { categoria?: string | null; chegada?: string | null; saida?: string | null }
}): Promise<string[]> {
  const members = linkedMembers(params.ev)
  const linked: string[] = []
  const now = new Date().toISOString()
  for (const member of members) {
    const id = member.vinculo!.application_id
    const { data: row } = await db.from('school_applications').select('id, form_data').eq('id', id).is('group_id', null).maybeSingle()
    if (!row) continue
    const fd = (row.form_data as Record<string, unknown> | null) ?? {}
    const ev = readEventData(fd)
    if (ev?.membro) continue
    // Tinha hospedagem própria: passa a ficar no quarto da família ou continua separado.
    const lodging = member.vinculo!.hospedagem ? (memberLodgesWithFamily(member) ? 'familia' as const : 'separada' as const) : null
    const { data: updated } = await db.from('school_applications').update({
      group_id: params.responsibleApplicationId,
      group_role: member.parentesco,
      form_data: {
        ...fd,
        ev: {
          ...(ev ?? {}),
          membro: {
            responsavel_application_id: params.responsibleApplicationId,
            responsavel_nome: params.responsibleName,
            parentesco: member.parentesco,
            vinculada: {
              em: now, anterior_group_id: null, anterior_group_role: null,
              ...(ev ? {} : { sem_ev: true }),
              ...(lodging ? { hospedagem: lodging } : {}),
            },
          },
        },
      },
    }).eq('id', id).is('group_id', null).select('id')
    if (!updated?.length) continue
    linked.push(id)

    if (lodging === 'familia') {
      const s4 = (fd.s4 as Record<string, string> | undefined) ?? {}
      const own = [lodgingCategoryLabel(s4.categoria_hospedagem), formatStay(s4.data_chegada, s4.data_saida)].filter(Boolean).join(', ')
      const family = [lodgingCategoryLabel(params.familyLodging?.categoria), formatStay(params.familyLodging?.chegada, params.familyLodging?.saida)].filter(Boolean).join(', ')
      const first = member.nome.split(' ')[0] || member.nome
      await alertHospitalityLodgingChange(db, {
        organizationId: params.organizationId,
        applicationId: id,
        subject: `Mudança de hospedagem — ${member.nome}`,
        description: [
          `${member.nome} tinha inscrição própria com hospedagem${own ? ` (${own})` : ''} e foi vinculado(a) à família de ${params.responsibleName} como ${RELATION_LABEL[member.parentesco] ?? member.parentesco}.`,
          `Agora vai se hospedar com a família${family ? ` (${family})` : ''}.`,
          `Se já havia quarto ou cama definidos para ${first}, ajuste a hospedagem.`,
        ].join('\n\n'),
        arrivalDate: params.familyLodging?.chegada ?? s4.data_chegada,
        departureDate: params.familyLodging?.saida ?? s4.data_saida,
      })
    }

    const email = ((fd.s5 as Record<string, string> | undefined)?.email ?? '').trim()
    if (email) {
      const t = linkTexts(ev?.lang, params.responsibleName, member.nome, params.eventName, params.contactLine ?? null)
      const { sendNoticeEmail } = await import('@/lib/email/sendNoticeEmail')
      await sendNoticeEmail({ organizationId: params.organizationId, to: [email], subject: t.subject, title: t.title, paragraphs: t.paragraphs }).catch(() => {})
    }
  }
  return linked
}

function linkTexts(lang: string | undefined, responsavel: string, nome: string, evento: string, contato: string | null) {
  const first = nome.split(' ')[0] || nome
  if (lang === 'en') return {
    subject: `You were added to ${responsavel}'s family — ${evento}`,
    title: 'Registration linked to a family',
    paragraphs: [
      `Hi ${first}, ${responsavel} added you as family in the registration for ${evento}. From now on you appear together as a family (including lodging, if any).`,
      'Your own registration is still valid, with your payment and your ticket. Nothing changes for you and you do not need to pay again.',
      contato ? `If you do not recognize this, contact the organizers: ${contato}` : 'If you do not recognize this, contact the organizers.',
    ],
  }
  if (lang === 'es') return {
    subject: `Fuiste vinculado(a) a la familia de ${responsavel} — ${evento}`,
    title: 'Inscripción vinculada a una familia',
    paragraphs: [
      `Hola ${first}, ${responsavel} te incluyó como familia en la inscripción de ${evento}. A partir de ahora aparecen juntos como familia (también en el hospedaje, si lo hay).`,
      'Tu inscripción propia sigue valiendo, con tu pago y tu entrada. No cambia nada para ti y no necesitas pagar de nuevo.',
      contato ? `Si no reconoces esto, habla con la organización: ${contato}` : 'Si no reconoces esto, habla con la organización.',
    ],
  }
  return {
    subject: `Você foi vinculado(a) à família de ${responsavel} — ${evento}`,
    title: 'Inscrição vinculada a uma família',
    paragraphs: [
      `Olá, ${first}! ${responsavel} incluiu você como família na inscrição de ${evento}. A partir de agora vocês aparecem juntos como família (inclusive na hospedagem, se houver).`,
      'A sua inscrição continua valendo, com o seu pagamento e o seu ingresso. Nada muda para você e não é preciso pagar de novo.',
      contato ? `Se você não reconhece isso, fale com a organização: ${contato}` : 'Se você não reconhece isso, fale com a organização.',
    ],
  }
}

/** Desfaz o vínculo: a inscrição volta a ser individual e sai da lista da família do responsável. */
export async function unlinkFamilyMember(db: Db, applicationId: string, opts?: { responsibleGone?: boolean }): Promise<{ error?: string; responsibleId?: string }> {
  const { data: row } = await db.from('school_applications')
    .select('id, group_id, form_data').eq('id', applicationId).maybeSingle()
  const fd = (row?.form_data as Record<string, unknown> | null) ?? {}
  const ev = readEventData(fd)
  const vinculada = ev?.membro?.vinculada
  if (!row || !ev?.membro || !vinculada) return { error: 'Esta inscrição não foi vinculada a uma família.' }
  const responsibleId = row.group_id as string | null

  const restEv = { ...ev }
  delete restEv.membro
  // Inscrição do formulário antigo: não tinha `ev` antes do vínculo.
  const restFd: Record<string, unknown> = { ...fd, ev: restEv }
  if (vinculada.sem_ev) delete restFd.ev
  const { error } = await db.from('school_applications').update({
    group_id: vinculada.anterior_group_id,
    group_role: vinculada.anterior_group_role,
    form_data: restFd,
  }).eq('id', applicationId)
  if (error) return { error: 'Não foi possível desvincular. Tente de novo.' }

  // Tinha ido para o quarto da família: volta para a acomodação da própria
  // inscrição. Aviso ainda aberto → só fecha; já tratado → avisa a volta.
  if (vinculada.hospedagem === 'familia') {
    const closed = await closeOpenLodgingChangeAlert(db, applicationId, 'Vínculo com a família desfeito: a pessoa continua na acomodação da própria inscrição.')
    if (!closed) {
      const s1 = (fd.s1 as Record<string, string> | undefined) ?? {}
      const s4 = (fd.s4 as Record<string, string> | undefined) ?? {}
      const nome = (s1.nome ?? '').trim() || 'A pessoa'
      const own = [lodgingCategoryLabel(s4.categoria_hospedagem), formatStay(s4.data_chegada, s4.data_saida)].filter(Boolean).join(', ')
      const { data: orgRow } = await db.from('school_applications').select('organization_id').eq('id', applicationId).maybeSingle()
      if (orgRow?.organization_id) {
        await alertHospitalityLodgingChange(db, {
          organizationId: orgRow.organization_id as string,
          applicationId,
          subject: `Mudança de hospedagem — ${nome}`,
          description: [
            `${nome} foi desvinculado(a) da família de ${ev.membro.responsavel_nome} e volta para a hospedagem da própria inscrição${own ? ` (${own})` : ''}.`,
            'Se a pessoa já estava no quarto da família, ajuste a hospedagem.',
          ].join('\n\n'),
          arrivalDate: s4.data_chegada,
          departureDate: s4.data_saida,
        })
      }
    }
  }

  if (responsibleId && !opts?.responsibleGone) {
    const { data: resp } = await db.from('school_applications')
      .select('id, school_id, class_id, form_data').eq('id', responsibleId).maybeSingle()
    const respFd = (resp?.form_data as Record<string, unknown> | null) ?? null
    const respEv = readEventData(respFd)
    if (resp && respFd && respEv) {
      const familia = (respEv.familia ?? []).filter(m => m.vinculo?.application_id !== applicationId)
      const nextEv: EventFormData = { ...respEv, familia, modo: familia.length ? 'familia' : 'individual' }
      if (nextEv.escolhas) {
        const removed = (respEv.familia ?? []).find(m => m.vinculo?.application_id === applicationId)
        if (removed) {
          const rest = { ...nextEv.escolhas }
          delete rest[removed.key]
          nextEv.escolhas = rest
        }
      }
      const ctx = await loadEventFormContext(db, resp.school_id as string, resp.class_id as string | null)
      const nextFd = ctx?.config ? applyEventDerived(ctx.config, { ...respFd, ev: nextEv }) : { ...respFd, ev: { ...nextEv, pessoas: 1 + familia.length } }
      const { count } = await db.from('school_applications').select('id', { count: 'exact', head: true }).eq('group_id', responsibleId).neq('id', responsibleId)
      await db.from('school_applications').update({
        form_data: nextFd,
        ...(count ? {} : { group_id: null, group_role: null }),
      }).eq('id', responsibleId)
    }
  }
  return { responsibleId: responsibleId ?? undefined }
}

/** Responsável recusado/excluído: quem foi vinculado volta a ser inscrição individual (não perde a vaga dele). */
export async function releaseLinkedMembers(db: Db, responsibleApplicationIds: string[]): Promise<void> {
  if (!responsibleApplicationIds.length) return
  const { data } = await db.from('school_applications')
    .select('id, form_data').in('group_id', responsibleApplicationIds)
  for (const row of data ?? []) {
    if (readEventData(row.form_data as Record<string, unknown> | null)?.membro?.vinculada) {
      await unlinkFamilyMember(db, row.id, { responsibleGone: true })
    }
  }
}
