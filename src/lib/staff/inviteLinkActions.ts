'use server'

import { redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { getUnitInviteLink, parseDestination, resolveInviteLink, type InviteLinkInfo } from './inviteLinks'
import { createAndSendStaffApplication, sendDirectStaffInvite } from './staffApplicationInvite'

// Ações do link fixo de inscrição de obreiro (ver lib/staff/inviteLinks.ts).

/** Gestão/DH/líder: pega (ou cria) o link da unidade; `regenerate` troca por um novo. */
export async function getInviteLinkAction(slug: string, destination: string, regenerate = false): Promise<InviteLinkInfo> {
  const unit = parseDestination(destination)
  if (!unit) return { error: 'Escolha o ministério ou a escola.' }
  const { data: org } = await createAdminClient().from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) return { error: 'Organização não encontrada.' }
  return getUnitInviteLink(slug, org.id, unit, { regenerate })
}

export type InviteStartState = {
  error?: string
  /** Já enviou o formulário pra esta unidade — só falta acompanhar. */
  alreadySubmitted?: boolean
  firstName?: string
  values?: { fullName: string; email: string; phone: string }
}

const FINAL_STATUSES = ['convertido', 'aprovado', 'descartado', 'reprovado', 'cancelado', 'excluido']
const SUBMITTED_APP_STATUSES = ['enviado', 'em_analise', 'aprovado']
const digits = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '')
// Compara pelo final do número (com/sem DDI, com/sem 9 na frente não importa tanto quanto o resto).
const samePhone = (a: string, b: string) => a.length >= 8 && b.length >= 8 && a.slice(-8) === b.slice(-8)

/**
 * Página pública do link: a pessoa informa nome, WhatsApp e e-mail e cai no
 * formulário definitivo, com o destino travado na unidade do link. Se ela já
 * tem inscrição aberta ali (mesmo e-mail ou WhatsApp), continua a mesma em vez
 * de duplicar.
 */
export async function startApplicationFromInviteLink(slug: string, code: string, _prev: InviteStartState, fd: FormData): Promise<InviteStartState> {
  // Campo escondido: robô preenche, gente não vê.
  if ((fd.get('website') as string | null)?.trim()) return { error: 'Não foi possível continuar.' }

  const fullName = ((fd.get('full_name') as string | null) ?? '').trim().replace(/\s+/g, ' ')
  const email = ((fd.get('email') as string | null) ?? '').trim().toLowerCase()
  const phone = ((fd.get('phone') as string | null) ?? '').trim()
  const values = { fullName, email, phone }
  if (fullName.length < 3) return { error: 'Informe seu nome completo.', values }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Informe um e-mail válido.', values }
  if (digits(phone).length < 8) return { error: 'Informe seu WhatsApp com DDD.', values }

  const link = await resolveInviteLink(slug, code)
  if (!link || link.revoked) return { error: 'Este link não está mais ativo. Peça um novo a quem te enviou.', values }

  const db = createAdminClient()
  const col = link.unit.type === 'ministry' ? 'ministry_id' : 'school_id'
  const ministryId = link.unit.type === 'ministry' ? link.unit.id : null
  const schoolId = link.unit.type === 'school' ? link.unit.id : null
  const firstName = fullName.split(' ')[0]

  // Inscrição aberta da mesma pessoa nesta unidade?
  const { data: openForms } = await db.from('staff_interest_forms')
    .select('id, email, phone, status, staff_applications(id, status, token)')
    .eq('organization_id', link.organizationId).eq(col, link.unit.id)
    .not('status', 'in', `(${FINAL_STATUSES.map(s => `"${s}"`).join(',')})`)
  type OpenForm = { id: string; email: string | null; phone: string | null; status: string; staff_applications: { id: string; status: string; token: string | null }[] | null }
  const phoneDigits = digits(phone)
  const match = ((openForms ?? []) as unknown as OpenForm[]).find(f =>
    (f.email && f.email.trim().toLowerCase() === email) || samePhone(digits(f.phone), phoneDigits))

  if (match) {
    const apps = match.staff_applications ?? []
    if (apps.some(a => SUBMITTED_APP_STATUSES.includes(a.status))) return { alreadySubmitted: true, firstName }
    const draft = apps.find(a => a.status === 'rascunho' && a.token)
    if (draft) redirect(`/${slug}/formulario-obreiro/${draft.token}`)

    // Pré-inscrição pública ainda esperando contato: segue dela, sem criar outra.
    const res = await createAndSendStaffApplication({
      slug,
      organizationId: link.organizationId,
      interestFormId: match.id,
      ministryId,
      schoolId,
      fullName,
      email,
      phone,
      language: null,
      leaderAcceptedBy: link.createdBy,
    })
    if (!res.formPath) return { error: res.error ?? 'Não foi possível abrir o formulário. Tente de novo.', values }
    await db.from('staff_interest_forms').update({ status: 'formulario_enviado', invite_link_id: link.id }).eq('id', match.id)
    redirect(res.formPath)
  }

  const res = await sendDirectStaffInvite({
    slug,
    organizationId: link.organizationId,
    ministryId,
    schoolId,
    fullName,
    email,
    phone,
    message: null,
    // Quem gerou o link convidou: aparece como convite dele (e conta o aceite do líder).
    createdBy: link.createdBy,
    inviteLinkId: link.id,
  })
  if (!res.formPath) return { error: res.error ?? 'Não foi possível abrir o formulário. Tente de novo.', values }
  redirect(res.formPath)
}
