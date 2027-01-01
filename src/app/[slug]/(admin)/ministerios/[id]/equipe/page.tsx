import { requireMinistryAccess } from '@/lib/auth/page-access'
import Link from '@/components/ui/PrefetchLink'
import { createAdminClient } from '@/lib/supabase/admin'
import { redirect, notFound } from 'next/navigation'
import { Workflow } from 'lucide-react'
import {
  addMemberChecked, removeMember, approveRequest, rejectRequest,
  submitMemberRequest, cancelRequest,
  requestTransfer, respondTransferAsDestination, cancelTransfer, confirmTransferAsDH,
  inviteStaffMemberDirect,
} from '../actions'
import { isManagementRole, isOperationalManager, canAssignLeadership } from '@/lib/auth/permissions'
import { UnitLeadershipSection } from '@/components/units/UnitLeadershipSection'
import { Suspense } from 'react'
import { ScrollHighlight } from '@/components/ui/ScrollHighlight'
import { getOrgAndUser, getWorkspaceClient, getWorkspaceRole, getWorkspaceMinistry, getWorkspaceMinistryLink } from '../_data'
import { EnviarFormularioObreiroDiretoButton } from '@/components/inscricoes/EnviarFormularioObreiroDiretoButton'
import { MemberMoveActions } from '@/components/staff/MemberMoveActions'
import { getInviteLinkAction } from '@/lib/staff/inviteLinkActions'
import { getActiveInviteLinks } from '@/lib/staff/inviteLinks'
import { setTeacherLodgingAccess, getTeacherLodgingAccessMap } from '@/lib/school/teacherVisitRequests'
import { StaffInviteCard } from '@/components/staff/StaffInviteCard'
import { getOpenStaffCandidatesForUnit } from '@/lib/staff/unitCandidates'
import { UnitCandidatesCard } from '@/components/staff/UnitCandidatesCard'
import { getOpenTerminationsForUnit, getUnitPeople } from '@/lib/staff/termination'
import { getOpenLeavesByPerson } from '@/lib/staff/leave'
import { fmtIsoDate } from '@/lib/staff/leavePolicy'
import { UnitTerminationsCard } from '@/components/staff/termination/UnitTerminationsCard'
import { getDhNames, getOpenProcessesForUnit, getServingUnitNames, isSameUnit } from '@/lib/processes'
import type { UnitRef } from '@/lib/staff-loans'
import { StaffRequestPersonField } from '@/components/staff/StaffRequestPersonField'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'
import { TransferEvaluationView } from '@/components/staff/TransferEvaluationView'
import { TransferProgress } from '@/components/staff/TransferProgress'
import { SENDER_REPORT_MIN, asTransferScores, parseTransferScores } from '@/lib/staff/transferEvaluation'
import { OutgoingLoansCard, SentLoansCard } from '@/components/processos/UnitLoanCards'

type Props = {
  params: Promise<{ slug: string; id: string }>
  searchParams: Promise<{ msg?: string; pending?: string; erro?: string }>
}

const REQUEST_LABELS: Record<string, string> = {
  add_member:    'Adicionar membro',
  remove_member: 'Remover membro',
  change_role:   'Alterar papel',
}

function daysAgo(d: string) {
  return Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)
}

export default async function EquipePage({ params, searchParams }: Props) {
  const { slug, id } = await params
  await requireMinistryAccess(slug, id)
  const { msg, pending, erro } = await searchParams

  const supabase = await getWorkspaceClient()
  const sbAdmin = createAdminClient()

  const { user, orgId } = await getOrgAndUser(slug)
  if (!user || !orgId) notFound()

  type MemberRaw = {
    id: string; person_id: string; joined_at: string | null
    people: { full_name: string; birth_date: string | null } | null
    ministry_roles: { id: string; name: string } | null
  }
  type TransferRow = {
    id: string; person_id: string; from_ministry_id: string
    to_unit_type: string; to_ministry_id: string | null; to_school_id: string | null
    reason: string | null; status: string; created_at: string
    dest_notes: string | null; dh_notes: string | null
    evaluation: unknown; sender_report: string | null; requested_by: string
    dh_reviewed_at: string | null
  }

  // As 5 consultas abaixo não dependem uma da outra (nenhuma usa o resultado
  // de outra) — rodar em paralelo em vez de uma cadeia de awaits sequenciais
  // foi o que mais reduziu o tempo de troca de aba nesta tela: cada await
  // sequencial é uma ida a mais ao banco antes da próxima começar.
  const [ministry, { role, preview }, membersRes, ministryRolesRes, transfersRes, { data: linkedSchool }] = await Promise.all([
    getWorkspaceMinistry(orgId, id),
    getWorkspaceRole(user.id, orgId),
    supabase
      .from('ministry_members')
      .select('id, person_id, joined_at, people(full_name, birth_date), ministry_roles(id, name)')
      .eq('ministry_id', id)
      .eq('active', true)
      .order('joined_at', { ascending: true }),
    supabase.from('ministry_roles').select('id, name').eq('ministry_id', id),
    sbAdmin.from('ministry_transfers')
      .select('id, person_id, from_ministry_id, to_unit_type, to_ministry_id, to_school_id, reason, status, created_at, dest_notes, dh_notes, evaluation, sender_report, requested_by, dh_reviewed_at')
      .eq('organization_id', orgId)
      .or(`from_ministry_id.eq.${id},to_ministry_id.eq.${id}`)
      .order('created_at', { ascending: false })
      .limit(30),
    // Ministério "é" uma escola (schools.linked_ministry_id, migration 147) —
    // só nesse caso existe hospedagem de professor pra controlar visibilidade.
    sbAdmin.from('schools').select('id').eq('linked_ministry_id', id).eq('organization_id', orgId).maybeSingle(),
  ])

  const ministryName = ministry?.name ?? 'este ministério'
  const isManagement = isManagementRole(role)
  const canWrite = isOperationalManager(role)
  const canAssignLeader = canAssignLeadership(role)
  const members = (membersRes.data ?? []) as unknown as MemberRaw[]
  const ministryRoles = ministryRolesRes.data ?? []
  const transfers = (transfersRes.data ?? []) as TransferRow[]

  const transferPersonIds = [...new Set(transfers.map(t => t.person_id))]
  const transferMinistryIds = [...new Set(transfers.flatMap(t => [t.from_ministry_id, t.to_ministry_id]).filter((v): v is string => !!v))]
  const transferSchoolIds = [...new Set(transfers.map(t => t.to_school_id).filter((v): v is string => !!v))]

  // Quem também serve ativamente em outra escola/ministério — mostra como
  // tag "também em" (sem bloquear nada, só pra ficar visível pro DH onde
  // essa pessoa está "emprestada"). Independe do fluxo de aprovação de
  // staff_loans: cobre também quem entrou via "Solicitar adição" (líder
  // pede → DH aprova), que não passa pela checagem de empréstimo.
  async function loadOtherUnitByPerson(): Promise<Map<string, string>> {
    const map = new Map<string, string>()
    if (members.length === 0) return map
    const personIds = members.map(m => m.person_id)
    const [{ data: otherMinistryRows }, { data: otherSchoolRows }] = await Promise.all([
      sbAdmin.from('ministry_members').select('person_id, ministries(name)').in('person_id', personIds).eq('active', true).neq('ministry_id', id),
      sbAdmin.from('school_staff').select('person_id, schools(name)').in('person_id', personIds).eq('active', true),
    ])
    for (const r of (otherMinistryRows ?? []) as unknown as Array<{ person_id: string; ministries: { name: string } | null }>) {
      if (r.ministries?.name) map.set(r.person_id, r.ministries.name)
    }
    for (const r of (otherSchoolRows ?? []) as unknown as Array<{ person_id: string; schools: { name: string } | null }>) {
      if (r.schools?.name && !map.has(r.person_id)) map.set(r.person_id, r.schools.name)
    }
    return map
  }

  async function loadTransferMaps(): Promise<{ personMap: Map<string, string>; ministryMap: Map<string, string>; schoolMap: Map<string, string>; dhUnitIds: Set<string> }> {
    const [pRes, mRes, sRes] = await Promise.all([
      transferPersonIds.length > 0
        ? sbAdmin.from('people').select('id, full_name').in('id', transferPersonIds)
        : Promise.resolve({ data: [] as Array<{ id: string; full_name: string }> }),
      transferMinistryIds.length > 0
        ? sbAdmin.from('ministries').select('id, name, is_dh_unit').in('id', transferMinistryIds)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string; is_dh_unit: boolean }> }),
      transferSchoolIds.length > 0
        ? sbAdmin.from('schools').select('id, name').in('id', transferSchoolIds)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    ])
    return {
      personMap: new Map((pRes.data ?? []).map(p => [p.id, p.full_name])),
      ministryMap: new Map((mRes.data ?? []).map(m => [m.id, m.name])),
      dhUnitIds: new Set((mRes.data ?? []).filter(m => m.is_dh_unit).map(m => m.id as string)),
      schoolMap: new Map((sRes.data ?? []).map(sc => [sc.id, sc.name])),
    }
  }

  // Líder DESTE ministério (vínculo), não "tem papel lider_ministerio" — quem
  // lidera outro ministério e é só membro deste não ganha poderes aqui. Quem
  // já escreve direto (canWrite) não passa pelo fluxo de solicitação ao DH.
  // Quem dá o OK final, pra linha do tempo das transferências que esperam o DH.
  const awaitingDh = transfers.some(t => t.status === 'aceito_destino' || t.status === 'rejeitado_destino')
  const [ministryLink, otherUnitByPerson, transferMaps, dhNames] = await Promise.all([
    canWrite ? Promise.resolve(null) : getWorkspaceMinistryLink(user.id, orgId, role, preview, id),
    loadOtherUnitByPerson(),
    loadTransferMaps(),
    awaitingDh ? getDhNames(orgId) : Promise.resolve([] as string[]),
  ])
  const isLiderMinisterio = !canWrite && ministryLink === 'lider'
  const { personMap: transferPersonMap, ministryMap: transferMinistryMap, schoolMap: transferSchoolMap, dhUnitIds } = transferMaps
  // Este ministério é o DH (migration 186): transferência pra cá vale com o
  // aceite do líder daqui, sem o OK final do DH.
  const isDhUnit = ministry?.is_dh_unit === true
  // Quem tem o papel DH é o líder do ministério do DH (lib/units/leadership):
  // aqui ele continua transferindo, cancelando e recebendo gente pela equipe,
  // como qualquer líder — o resto da tela é a visão de gestão do DH.
  const handlesTransfers = isLiderMinisterio || (isDhUnit && role === 'dh')
  const goesToDhUnit = (t: TransferRow) => t.to_unit_type !== 'school' && dhUnitIds.has(t.to_ministry_id ?? '')
  const transferDestName = (t: TransferRow) => (t.to_unit_type === 'school'
    ? transferSchoolMap.get(t.to_school_id ?? '')
    : transferMinistryMap.get(t.to_ministry_id ?? '')) ?? '?'

  const canManageLodgingAccess = Boolean(linkedSchool) && (canWrite || role === 'lider_base' || isLiderMinisterio)

  // Processos em andamento que envolvem este ministério (ver lib/processes):
  //  • outgoingLoans — obreiros DAQUI pedidos em outra escola/ministério:
  //    o líder daqui responde e o pedido segue à vista até o OK do DH;
  //  • sentLoans — pedidos de quem já serve em outro lugar PRA CÁ, ainda
  //    em andamento (o líder acompanha e pode cancelar o que ele pediu).
  // O DH não responde por aqui: só vê o aviso e decide em /processos.
  const unitRef: UnitRef = { type: 'ministry', id }
  // Candidatos em andamento (lib/staff/unitCandidates): quem respondeu ao
  // link de inscrição daqui e ainda está no processo seletivo — mesma
  // visibilidade de /inscricoes (gestão, incl. lider_base, e líder do ministério).
  const canSeeCandidates = isManagement || isLiderMinisterio

  type PendingRaw = {
    id: string; request_type: string; notes: string | null; created_at: string
    person_id: string | null
    people: { full_name: string } | null
    ministry_roles: { name: string } | null
  }
  type OpenReqRaw = {
    id: string; request_type: string; notes: string | null
    created_at: string; status: string; person_id: string | null
    people: { full_name: string } | null
    ministry_roles: { name: string } | null
  }

  // Daqui em diante tudo depende só do papel/vínculo já resolvidos: uma ida só.
  const [
    lodgingAccessMap,
    [unitProcesses, servingUnitNames, candidates, terminations, unitPeople, leaveByPerson],
    transferDests,
    managementData,
    leaderData,
  ] = await Promise.all([
    canManageLodgingAccess
      ? getTeacherLodgingAccessMap(linkedSchool!.id, members.map(m => m.person_id))
      : Promise.resolve(new Map<string, boolean>()),
    Promise.all([
      canWrite || isLiderMinisterio ? getOpenProcessesForUnit(orgId, slug, unitRef) : Promise.resolve([]),
      canWrite || isLiderMinisterio ? getServingUnitNames(orgId, unitRef) : Promise.resolve(new Map<string, string>()),
      canSeeCandidates ? getOpenStaffCandidatesForUnit(orgId, slug, unitRef) : Promise.resolve([]),
      canSeeCandidates ? getOpenTerminationsForUnit(orgId, unitRef) : Promise.resolve([]),
      canSeeCandidates ? getUnitPeople(unitRef) : Promise.resolve([]),
      // Afastados continuam na equipe — selo "Afastado até…".
      getOpenLeavesByPerson(orgId, members.map(x => x.person_id)),
    ]),
    // Destinos do "Transferir": outros ministérios e as escolas (menos a
    // escola ligada a este ministério — é o mesmo time).
    isLiderMinisterio || isManagement
      ? Promise.all([
          supabase.from('ministries')
            .select('id, name').eq('organization_id', orgId).eq('active', true).neq('id', id).order('name'),
          sbAdmin.from('schools')
            .select('id, name').eq('organization_id', orgId).eq('active', true).order('name'),
        ])
      : Promise.resolve(null),
    isManagement
      ? Promise.all([
          supabase.from('people').select('id, full_name').eq('organization_id', orgId).order('full_name'),
          supabase.from('ministry_pending_requests')
            .select('id, request_type, notes, created_at, person_id, people(full_name), ministry_roles(name)')
            .eq('ministry_id', id).eq('status', 'pendente').order('created_at', { ascending: true }),
        ])
      : Promise.resolve(null),
    isLiderMinisterio
      ? Promise.all([
          // Admin: a RLS exige o papel lider_ministerio; o vínculo já foi validado acima.
          sbAdmin.from('ministry_pending_requests')
            .select('id, request_type, notes, created_at, status, person_id, people(full_name), ministry_roles(name)')
            .eq('ministry_id', id).eq('requested_by', user.id).eq('status', 'pendente')
            .order('created_at', { ascending: false }),
          supabase.from('people').select('id, full_name').eq('organization_id', orgId).order('full_name'),
        ])
      : Promise.resolve(null),
  ])
  const outgoingLoans = handlesTransfers
    ? unitProcesses.filter(p => p.kind === 'emprestimo' && isSameUnit(p.fromUnit, unitRef))
    : []
  const sentLoans = isLiderMinisterio
    ? unitProcesses.filter(p => p.kind === 'emprestimo' && isSameUnit(p.toUnit, unitRef))
    : []

  const otherMinistries: Array<{ id: string; name: string }> = transferDests?.[0].data ?? []
  const transferSchools: Array<{ id: string; name: string }> = (transferDests?.[1].data ?? []).filter(sc => sc.id !== linkedSchool?.id)

  const activeMemberPersonIds = new Set(members.map(m => m.person_id))
  const availablePeople: Array<{ id: string; full_name: string }> = (managementData?.[0].data ?? []).filter(p => !activeMemberPersonIds.has(p.id))
  const pendingRequests = (managementData?.[1].data ?? []) as unknown as PendingRaw[]
  const myOpenRequests = (leaderData?.[0].data ?? []) as unknown as OpenReqRaw[]
  const leaderPeopleList: Array<{ id: string; full_name: string }> = (leaderData?.[1].data ?? []).filter(p => !activeMemberPersonIds.has(p.id))

  const handleAddMember = async (formData: FormData) => {
    'use server'
    const personId = formData.get('person_id') as string
    if (!personId) return
    // Tipo e período só vêm quando a pessoa já serve em outro lugar (ver StaffRequestPersonField).
    const startsOn = (formData.get('starts_on') as string) || new Date().toISOString().slice(0, 10)
    const endsOn = (formData.get('ends_on') as string) || null
    if (endsOn && endsOn < startsOn) {
      redirect(`/${slug}/ministerios/${id}/equipe?erro=${encodeURIComponent('A data final do acúmulo é antes da data de início.')}`)
    }
    const result = await addMemberChecked({
      orgId, ministryId: id, personId, roleId: (formData.get('role_id') as string) || null,
      requestedBy: user.id, moveType: formData.get('move_type') === 'transferencia' ? 'transferencia' : 'acumulo',
      startsOn, endsOn,
    })
    redirect(result === 'pending_loan' ? `/${slug}/ministerios/${id}/equipe?pending=1` : `/${slug}/ministerios/${id}/equipe`)
  }
  const handleRemoveMember = async (formData: FormData) => {
    'use server'
    await removeMember(formData.get('member_id') as string)
    redirect(`/${slug}/ministerios/${id}/equipe`)
  }
  const handleApprove = async (formData: FormData) => {
    'use server'
    await approveRequest(formData.get('request_id') as string)
    redirect(`/${slug}/ministerios/${id}/equipe`)
  }
  const handleReject = async (formData: FormData) => {
    'use server'
    await rejectRequest(formData.get('request_id') as string)
    redirect(`/${slug}/ministerios/${id}/equipe`)
  }
  const handleRequestAdd = async (formData: FormData) => {
    'use server'
    const personId = formData.get('person_id') as string
    if (!personId) return
    const { requestStaffForUnit } = await import('@/lib/staff-loans')
    const result = await requestStaffForUnit({
      orgId, to: { type: 'ministry', id }, personId, requestedBy: user.id,
      role: null, ministryRoleId: (formData.get('role_id') as string) || null,
      notes: (formData.get('notes') as string)?.trim() || null,
      moveType: formData.get('move_type') === 'transferencia' ? 'transferencia' : 'acumulo',
      startsOn: (formData.get('starts_on') as string) || null,
      endsOn: (formData.get('ends_on') as string) || null,
    })
    if (result === 'invalid_period') {
      redirect(`/${slug}/ministerios/${id}/equipe?erro=${encodeURIComponent('A data final do acúmulo é antes da data de início.')}`)
    }
    redirect(`/${slug}/ministerios/${id}/equipe?msg=${result === 'pending_loan' ? 'pedido_lider' : 'enviada'}`)
  }
  const handleCancelLoan = async (formData: FormData) => {
    'use server'
    const { cancelStaffLoan } = await import('@/lib/staff-loans')
    await cancelStaffLoan(formData.get('loan_id') as string, user.id)
    redirect(`/${slug}/ministerios/${id}/equipe`)
  }
  const handleRequestRemove = async (formData: FormData) => {
    'use server'
    const personId = formData.get('person_id') as string
    if (!personId) return
    await submitMemberRequest(
      orgId, id, user.id, 'remove_member',
      personId, null, (formData.get('notes') as string) || null,
    )
    redirect(`/${slug}/ministerios/${id}/equipe?msg=enviada`)
  }
  const handleCancelRequest = async (formData: FormData) => {
    'use server'
    await cancelRequest(formData.get('request_id') as string)
    redirect(`/${slug}/ministerios/${id}/equipe`)
  }
  const handleRequestTransfer = async (formData: FormData) => {
    'use server'
    const personId = formData.get('person_id') as string
    const [toType, toId] = ((formData.get('destination') as string) ?? '').split(':')
    const reason = (formData.get('reason') as string)?.trim() || null
    const senderReport = (formData.get('sender_report') as string)?.trim() || ''
    const evaluation = parseTransferScores(formData)
    // O formulário já exige tudo; aqui é a garantia do lado do servidor.
    const problem = !personId || !toId || (toType !== 'ministry' && toType !== 'school') ? 'Escolha para onde transferir.'
      : !reason ? 'Explique o motivo da saída.'
      : !evaluation ? 'Dê uma nota de 0 a 10 em cada item da avaliação.'
      : senderReport.length < SENDER_REPORT_MIN ? `Descreva a pessoa com pelo menos ${SENDER_REPORT_MIN} caracteres.`
      : null
    if (problem || (toType !== 'ministry' && toType !== 'school')) {
      redirect(`/${slug}/ministerios/${id}/equipe?erro=${encodeURIComponent(problem ?? 'Escolha para onde transferir.')}`)
    }
    await requestTransfer({
      organizationId: orgId, personId, fromMinistryId: id, to: { type: toType, id: toId },
      requestedBy: user.id, reason, evaluation, senderReport,
    })
    redirect(`/${slug}/ministerios/${id}/equipe?msg=transfer_enviada`)
  }
  const handleRespondTransfer = async (formData: FormData) => {
    'use server'
    const transferId = formData.get('transfer_id') as string
    const accept = formData.get('accept') === 'true'
    const notes = (formData.get('notes') as string)?.trim() || null
    const { final } = await respondTransferAsDestination(transferId, user.id, accept, notes, { type: 'ministry', id })
    // highlight: rola até a linha do tempo dessa pessoa em "Chegando à equipe".
    const msgKey = final ? (accept ? 'transfer_concluida' : 'transfer_recusada_final') : (accept ? 'transfer_aceita' : 'transfer_rejeitada')
    redirect(`/${slug}/ministerios/${id}/equipe?msg=${msgKey}&highlight=${transferId}`)
  }
  // Ministério do DH: transferência aceita antes da regra nova (migration 186)
  // ficou esperando um OK final que pra cá não existe — o líder conclui.
  const handleConcludeTransfer = async (formData: FormData) => {
    'use server'
    const transferId = formData.get('transfer_id') as string
    if (!handlesTransfers || !isDhUnit) return
    // Cliente criado aqui dentro: capturar o sbAdmin de fora faz o Next tentar
    // serializar o objeto junto com a action (Maximum call stack size exceeded).
    const { data: t } = await createAdminClient().from('ministry_transfers').select('to_ministry_id, status').eq('id', transferId).maybeSingle()
    if (t?.to_ministry_id !== id || t.status !== 'aceito_destino') {
      redirect(`/${slug}/ministerios/${id}/equipe?erro=${encodeURIComponent('Essa transferência já foi concluída ou mudou.')}`)
    }
    await confirmTransferAsDH(transferId, user.id, true, null)
    redirect(`/${slug}/ministerios/${id}/equipe?msg=transfer_concluida&highlight=${transferId}`)
  }
  // Qualquer líder deste ministério desiste da transferência enquanto o DH
  // não decidiu (não só quem pediu).
  const handleCancelTransfer = async (formData: FormData) => {
    'use server'
    if (!handlesTransfers) return
    await cancelTransfer(formData.get('transfer_id') as string, user.id, id)
    redirect(`/${slug}/ministerios/${id}/equipe?msg=transfer_cancelada`)
  }
  // Se o DH já decidiu em Processos nesse meio-tempo, a resposta do líder não
  // vale mais — avisa em vez de quebrar a tela.
  const handleApproveLoan = async (formData: FormData) => {
    'use server'
    const { approveStaffLoan } = await import('@/lib/staff-loans')
    try {
      await approveStaffLoan(formData.get('loan_id') as string, user.id, (formData.get('recommendation') as string)?.trim() || null)
    } catch (e) {
      redirect(`/${slug}/ministerios/${id}/equipe?erro=${encodeURIComponent(e instanceof Error ? e.message : 'Não foi possível responder.')}`)
    }
    redirect(`/${slug}/ministerios/${id}/equipe?msg=emprestimo_aprovado`)
  }
  const handleRejectLoan = async (formData: FormData) => {
    'use server'
    const { rejectStaffLoan } = await import('@/lib/staff-loans')
    try {
      await rejectStaffLoan(formData.get('loan_id') as string, user.id, (formData.get('recommendation') as string)?.trim() || null)
    } catch (e) {
      redirect(`/${slug}/ministerios/${id}/equipe?erro=${encodeURIComponent(e instanceof Error ? e.message : 'Não foi possível responder.')}`)
    }
    redirect(`/${slug}/ministerios/${id}/equipe?msg=emprestimo_recusado`)
  }
  const handleSetLodgingAccess = async (formData: FormData) => {
    'use server'
    const personId = formData.get('person_id') as string
    if (!personId || !linkedSchool) return
    await setTeacherLodgingAccess({
      organizationId: orgId,
      schoolId: linkedSchool.id,
      personId,
      canView: formData.get('can_view') === 'sim',
      setBy: user.id,
    })
    redirect(`/${slug}/ministerios/${id}/equipe`)
  }
  const handleEnviarFormularioDireto = async (formData: FormData) => {
    'use server'
    return inviteStaffMemberDirect({
      slug,
      organizationId: orgId,
      ministryId: id,
      fullName: (formData.get('full_name') as string)?.trim() ?? '',
      email: (formData.get('email') as string) || null,
      phone: (formData.get('phone') as string) || null,
      message: (formData.get('message') as string) || null,
      createdBy: user.id,
    })
  }

  const msgs: Record<string, { text: string; cls: string }> = {
    enviada:               { text: 'Solicitação enviada. O DH será notificado.', cls: 'bg-blue-50 border-blue-200 text-blue-700' },
    transfer_enviada:      { text: 'Transferência solicitada.', cls: 'bg-blue-50 border-blue-200 text-blue-700' },
    transfer_cancelada:    { text: 'Transferência cancelada. A pessoa continua na equipe.', cls: 'bg-gray-50 border-gray-200 text-gray-700' },
    transfer_aceita:       { text: 'Você aceitou. Agora falta só o OK final do DH — veja abaixo em que pé está.', cls: 'bg-green-50 border-green-200 text-green-700' },
    transfer_rejeitada:    { text: 'Você recusou. O DH dá a decisão final — veja abaixo em que pé está.', cls: 'bg-purple-50 border-purple-200 text-purple-800' },
    transfer_concluida:    { text: 'Pronto: transferência concluída. A pessoa já está em Membros, e quem pediu foi avisado.', cls: 'bg-green-50 border-green-200 text-green-700' },
    transfer_recusada_final: { text: 'Você recusou. A pessoa continua onde estava, e quem pediu foi avisado.', cls: 'bg-gray-50 border-gray-200 text-gray-700' },
    pedido_lider:          { text: 'Essa pessoa já serve em outro lugar — o pedido foi para o líder de lá responder, e o DH dá o OK final.', cls: 'bg-purple-50 border-purple-200 text-purple-800' },
    emprestimo_aprovado:   { text: 'Você aceitou o pedido. O DH dá o OK final.', cls: 'bg-green-50 border-green-200 text-green-700' },
    emprestimo_recusado:   { text: 'Você recusou o pedido. O DH dá a decisão final.', cls: 'bg-purple-50 border-purple-200 text-purple-800' },
  }
  const msgInfo = msg ? msgs[msg] : null
  const INPUT = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400'
  const todayStr = new Date().toISOString().slice(0, 10)
  const formatBirthday = (birthDate: string | null) => birthDate
    ? new Date(`${birthDate}T00:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
    : null

  return (
    <>
    <Suspense><ScrollHighlight /></Suspense>
    <main className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto overflow-y-auto flex-1">
      <p className="text-xs text-gray-400 -mt-2">
        Vínculo de líderes e obreiros com este ministério — quem serve aqui e com que papel.
      </p>

      {msgInfo && (
        <div className={`border rounded-lg px-4 py-3 text-sm ${msgInfo.cls}`}>{msgInfo.text}</div>
      )}
      {erro && (
        <div className="border rounded-lg px-4 py-3 text-sm bg-red-50 border-red-200 text-red-700">{erro}</div>
      )}
      {pending && (
        <div className="border rounded-lg px-4 py-3 text-sm bg-purple-50 border-purple-200 text-purple-800">
          Essa pessoa já serve em outra escola/ministério — o pedido foi para o líder de lá. Acompanhe em Processos.
        </div>
      )}

      {/* Liderança: lugar principal para definir o líder (lib/units/leadership) */}
      <UnitLeadershipSection orgId={orgId} slug={slug} unit={{ type: 'ministry', id }} unitName={ministry?.name ?? 'Este ministério'} canAssign={canAssignLeader} />

      {/* DH: não responde por aqui — vê que há processo andando e decide em /processos */}
      {canWrite && unitProcesses.length > 0 && (
        <Link
          href={`/${slug}/processos`}
          className="group flex items-center gap-3 rounded-xl border border-purple-200 bg-purple-50 px-4 py-3 transition-all hover:shadow-md hover:-translate-y-0.5"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-purple-600 text-white"><Workflow size={16} aria-hidden /></span>
          <span className="min-w-0 flex-1 text-sm text-purple-900">
            <span className="font-semibold group-hover:text-purple-700">
              {unitProcesses.length === 1 ? '1 processo em andamento' : `${unitProcesses.length} processos em andamento`}
            </span>{' '}
            envolvendo {ministryName}
          </span>
          <span className="shrink-0 text-xs font-semibold text-purple-700">Abrir →</span>
        </Link>
      )}

      {(canWrite || isLiderMinisterio) && (
        <StaffInviteCard unitLabel={ministryName}>
          <EnviarFormularioObreiroDiretoButton
            slug={slug}
            action={handleEnviarFormularioDireto}
            fixedDestination={{ type: 'ministry', id, label: ministryName }}
            inviteLinkAction={getInviteLinkAction.bind(null, slug)}
            inviteLinksPreload={getActiveInviteLinks(slug, orgId, [{ type: 'ministry', id }])}
            buttonLabel="Convidar"
            alwaysShowLabel
            buttonClassName="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-700 whitespace-nowrap"
          />
        </StaffInviteCard>
      )}

      {canSeeCandidates && (
        <UnitCandidatesCard
          candidates={candidates}
          unitLabel={ministryName}
          inscricoesHref={`/${slug}/inscricoes?tab=obreiro&unidade=ministerio:${id}`}
        />
      )}
      {canSeeCandidates && <UnitTerminationsCard orgId={orgId} slug={slug} requests={terminations} people={unitPeople} />}

      {/* Pedidos de obreiro daqui feitos por outra unidade — o líder responde, o DH dá o OK final */}
      <OutgoingLoansCard loans={outgoingLoans} approveAction={handleApproveLoan} rejectAction={handleRejectLoan} />

      {/* Chegando à equipe: o líder daqui já respondeu e falta o DH — ou o DH
          decidiu há pouco. Sem isso a pessoa sumia da tela depois do aceite. */}
      {(isLiderMinisterio || canWrite) && (() => {
        const weekAgo = Date.now() - 7 * 86_400_000
        const arriving = transfers.filter(t => t.to_ministry_id === id && (
          t.status === 'aceito_destino' || t.status === 'rejeitado_destino'
          || ((t.status === 'efetivado' || t.status === 'rejeitado_dh') && !!t.dh_reviewed_at && new Date(t.dh_reviewed_at).getTime() > weekAgo)
        ))
        if (arriving.length === 0) return null
        return (
          <div id="transferencias-chegando" className="scroll-mt-20 bg-white rounded-xl border border-blue-200 p-5">
            <h2 className="text-sm font-semibold text-blue-800 mb-3">Chegando à equipe</h2>
            <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
              {arriving.map(t => (
                <li key={t.id} id={`item-${t.id}`} className="border border-gray-100 rounded-lg p-3 space-y-3">
                  <div>
                    <p className="text-sm font-medium text-gray-800">{transferPersonMap.get(t.person_id) ?? '—'}</p>
                    <p className="text-xs text-gray-500">Vindo de {transferMinistryMap.get(t.from_ministry_id) ?? '?'}</p>
                  </div>
                  <TransferProgress
                    status={t.status}
                    personName={transferPersonMap.get(t.person_id) ?? 'A pessoa'}
                    fromName={transferMinistryMap.get(t.from_ministry_id) ?? 'origem'}
                    toName={ministryName}
                    viewer="destino"
                    dhNames={dhNames}
                    okHref={canWrite && !isDhUnit ? `/${slug}/processos?highlight=${t.id}` : null}
                    finalOnAccept={isDhUnit}
                    action={isDhUnit && handlesTransfers && t.status === 'aceito_destino' ? (
                      <form action={handleConcludeTransfer}>
                        <input type="hidden" name="transfer_id" value={t.id} />
                        <SubmitButton pendingText="Concluindo…" className="px-3 py-1.5 bg-green-600 text-white text-xs font-semibold rounded-lg hover:bg-green-700 disabled:opacity-60 transition-colors">
                          Concluir transferência
                        </SubmitButton>
                      </form>
                    ) : null}
                  />
                </li>
              ))}
            </ul>
          </div>
        )
      })()}

      {/* Membros */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="text-sm font-semibold text-gray-700 mb-3">Membros ({members.length})</h2>
        {members.length > 0 ? (
          <ul className="divide-y divide-gray-100 mb-3">
            {members.map(m => {
              const hasPendingTransfer = transfers.some(t => t.person_id === m.person_id && ['pendente_destino', 'aceito_destino', 'rejeitado_destino'].includes(t.status))
              // Transferência DAQUI ainda aberta: o líder pode desistir.
              const outgoingTransfer = transfers.find(t => t.person_id === m.person_id && t.from_ministry_id === id && ['pendente_destino', 'aceito_destino', 'rejeitado_destino'].includes(t.status))
              const birthday = formatBirthday(m.people?.birth_date ?? null)
              const canViewLodging = lodgingAccessMap.get(m.person_id) ?? false
              return (
                <li key={m.id} className="py-2.5">
                <div className="flex flex-wrap items-start justify-between gap-x-2">
                  <div className="min-w-0 flex-1">
                    <span className="text-sm font-medium text-gray-900">{m.people?.full_name ?? '—'}</span>
                    {m.ministry_roles && (
                      <span className="ml-2 text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">{m.ministry_roles.name}</span>
                    )}
                    {birthday && <span className="ml-2 text-xs text-gray-400">🎂 {birthday}</span>}
                    {hasPendingTransfer && (
                      <span className="ml-2 text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">Em transferência</span>
                    )}
                    {leaveByPerson.has(m.person_id) && (
                      <span className="ml-2 text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                        {leaveByPerson.get(m.person_id)!.status === 'vencido' ? 'Afastamento vencido' : `Afastado até ${fmtIsoDate(leaveByPerson.get(m.person_id)!.endsOn)}`}
                      </span>
                    )}
                    {otherUnitByPerson.has(m.person_id) && (
                      <span className="ml-2 text-xs bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full">
                        também em: {otherUnitByPerson.get(m.person_id)}
                      </span>
                    )}
                  </div>
                  {canAssignLeader && (
                    <Link href={`?lider=${m.person_id}#lideranca`} scroll={false} className="flex-shrink-0 mr-3 text-xs font-medium text-brand-600 hover:underline">Tornar líder</Link>
                  )}
                  {/* DH: remove direto */}
                  {canWrite && (
                    <form action={handleRemoveMember} className="flex-shrink-0">
                      <input type="hidden" name="member_id" value={m.id} />
                      <SubmitButton className="text-xs text-red-400 hover:text-red-600 transition-colors">Remover</SubmitButton>
                    </form>
                  )}
                  {/* Líder: desistir da transferência em andamento */}
                  {handlesTransfers && outgoingTransfer && (
                    <form action={handleCancelTransfer} className="flex-shrink-0">
                      <input type="hidden" name="transfer_id" value={outgoingTransfer.id} />
                      <ConfirmSubmitButton
                        title="Cancelar transferência?"
                        confirmMessage={`${m.people?.full_name ?? 'A pessoa'} continua na equipe e o pedido para ${transferDestName(outgoingTransfer)} é encerrado. O líder de lá é avisado.`}
                        loadingLabel="Cancelando…"
                        className="text-xs font-medium text-gray-500 hover:text-red-600 transition-colors"
                      >
                        Cancelar transferência
                      </ConfirmSubmitButton>
                    </form>
                  )}
                  {/* Líder: transferir (ministério ou escola) / solicitar remoção */}
                  {handlesTransfers && !hasPendingTransfer && (
                    <MemberMoveActions
                      personId={m.person_id}
                      personName={m.people?.full_name ?? 'esta pessoa'}
                      ministries={otherMinistries}
                      schools={transferSchools}
                      transferAction={handleRequestTransfer}
                      removeAction={isLiderMinisterio ? handleRequestRemove : undefined}
                    />
                  )}
                </div>
                {canManageLodgingAccess && (
                  <details className="mt-1">
                    <summary className="text-[11px] text-gray-400 hover:text-brand-600 cursor-pointer select-none">Permissões</summary>
                    <form action={handleSetLodgingAccess} className="mt-1.5 flex items-center gap-2">
                      <input type="hidden" name="person_id" value={m.person_id} />
                      <label className="flex items-center gap-1.5 text-xs text-gray-600">
                        <input type="checkbox" name="can_view" value="sim" defaultChecked={canViewLodging} className="rounded border-gray-300" />
                        Pode ver a hospedagem do professor visitante
                      </label>
                      <SubmitButton className="px-2 py-1 text-[11px] font-medium rounded bg-gray-100 hover:bg-gray-200 text-gray-600 transition-colors">Salvar</SubmitButton>
                    </form>
                  </details>
                )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-gray-500 mb-3">Nenhum membro ainda. Quem tiver a inscrição de obreiro aprovada para este ministério entra aqui{canWrite && availablePeople.length > 0 ? ' — ou adicione alguém da base abaixo' : ''}.</p>
        )}

        {/* DH: add direto */}
        {canWrite && availablePeople.length > 0 && (
          <details className={members.length > 0 ? 'border-t border-gray-100 pt-3' : ''}>
            <summary className="text-sm text-brand-600 cursor-pointer select-none font-medium">+ Adicionar membro</summary>
            <form action={handleAddMember} className="mt-3 space-y-2">
              <StaffRequestPersonField
                options={availablePeople.map(p => ({ id: p.id, label: p.full_name, servesIn: servingUnitNames.get(p.id) ?? null }))}
                inputClassName={INPUT}
                todayStr={todayStr}
              />
              {ministryRoles.length > 0 && (
                <select name="role_id" className={INPUT}>
                  <option value="">Sem papel</option>
                  {ministryRoles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              )}
              <SubmitButton className="w-full px-4 py-2 text-sm font-medium rounded-lg bg-brand-500 hover:bg-brand-600 text-white transition-colors">Adicionar</SubmitButton>
            </form>
          </details>
        )}

        {/* Líder: solicitar adição */}
        {isLiderMinisterio && leaderPeopleList.length > 0 && (
          <details className={members.length > 0 ? 'border-t border-gray-100 pt-3' : ''}>
            <summary className="text-sm text-brand-600 cursor-pointer select-none font-medium">+ Solicitar adição de membro</summary>
            <form action={handleRequestAdd} className="mt-3 space-y-2">
              <StaffRequestPersonField
                options={leaderPeopleList.map(p => ({ id: p.id, label: p.full_name, servesIn: servingUnitNames.get(p.id) ?? null }))}
                inputClassName={INPUT}
                todayStr={todayStr}
              />
              {ministryRoles.length > 0 && (
                <select name="role_id" className={INPUT}>
                  <option value="">Sem papel específico</option>
                  {ministryRoles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              )}
              <input name="notes" placeholder="Observação (opcional)" className={INPUT} />
              <SubmitButton className="w-full px-4 py-2 text-sm font-medium rounded-lg bg-brand-500 hover:bg-brand-600 text-white transition-colors">Enviar Solicitação</SubmitButton>
            </form>
          </details>
        )}
      </div>

      {/* DH: solicitações pendentes */}
      {canWrite && pendingRequests.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="text-sm font-semibold text-gray-700 mb-3">
            Solicitações do Líder
            <span className="ml-2 text-xs bg-yellow-100 text-yellow-700 px-1.5 py-0.5 rounded-full">{pendingRequests.length}</span>
          </h2>
          <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
            {pendingRequests.map(req => {
              const pName = (req.people as { full_name: string } | null)?.full_name
              const rName = (req.ministry_roles as { name: string } | null)?.name
              return (
                <li key={req.id} id={`item-${req.id}`} className="border border-gray-100 rounded-lg p-3 space-y-2 scroll-mt-20">
                  <div className="flex justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-gray-800">{REQUEST_LABELS[req.request_type] ?? req.request_type}</p>
                      {pName && <p className="text-xs text-gray-500 mt-0.5">{pName}{rName ? ` → ${rName}` : ''}</p>}
                      {req.notes && <p className="text-xs text-gray-400 italic mt-0.5">&ldquo;{req.notes}&rdquo;</p>}
                    </div>
                    <span className="text-xs text-gray-400 whitespace-nowrap flex-shrink-0">{daysAgo(req.created_at)}d</span>
                  </div>
                  <div className="flex gap-2">
                    <form action={handleApprove}><input type="hidden" name="request_id" value={req.id} /><SubmitButton className="px-3 py-1.5 bg-green-500 text-white text-xs font-medium rounded-lg hover:bg-green-600 transition-colors">Aprovar</SubmitButton></form>
                    <form action={handleReject}><input type="hidden" name="request_id" value={req.id} /><SubmitButton className="px-3 py-1.5 border border-red-200 text-red-500 text-xs font-medium rounded-lg hover:bg-red-50 transition-colors">Rejeitar</SubmitButton></form>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {/* Líder: transferências recebidas */}
      {handlesTransfers && (() => {
        const incoming = transfers.filter(t => t.to_ministry_id === id && t.status === 'pendente_destino')
        if (incoming.length === 0) return null
        return (
          <div id="transferencias-recebidas" className="scroll-mt-20 bg-white rounded-xl border border-amber-200 p-5">
            <h2 className="text-sm font-semibold text-amber-700 mb-3">
              Transferências Recebidas
              <span className="ml-2 text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full">{incoming.length}</span>
            </h2>
            <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
              {incoming.map(t => (
                <li key={t.id} className="border border-amber-100 rounded-lg p-3 space-y-2">
                  <p className="text-sm font-medium text-gray-800">{transferPersonMap.get(t.person_id) ?? '—'}</p>
                  <p className="text-xs text-gray-500">Vindo de: {transferMinistryMap.get(t.from_ministry_id) ?? '?'}</p>
                  {t.reason && <p className="text-xs text-gray-600"><span className="font-medium text-gray-700">Motivo da saída:</span> {t.reason}</p>}
                  <TransferEvaluationView scores={asTransferScores(t.evaluation)} report={t.sender_report} fromName={transferMinistryMap.get(t.from_ministry_id) ?? 'origem'} />
                  {isDhUnit && (
                    <p className="text-xs text-blue-800 bg-blue-50 border border-blue-100 rounded-lg px-2.5 py-1.5">
                      Seu aceite já conclui: a pessoa entra na equipe na hora, sem o OK final do DH.
                    </p>
                  )}
                  <form action={handleRespondTransfer} className="flex gap-2 pt-1">
                    <input type="hidden" name="transfer_id" value={t.id} />
                    <input name="notes" placeholder="Observação (opcional)" className="flex-1 border border-gray-300 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-brand-400" />
                    <SubmitButton name="accept" value="true" pendingText="Enviando…" className="px-3 py-1.5 bg-green-500 text-white text-xs font-medium rounded-lg hover:bg-green-600 disabled:opacity-60 transition-colors">Aceitar</SubmitButton>
                    <SubmitButton name="accept" value="false" pendingText="Enviando…" className="px-3 py-1.5 border border-red-200 text-red-500 text-xs font-medium rounded-lg hover:bg-red-50 disabled:opacity-60 transition-colors">Recusar</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </div>
        )
      })()}

      {/* Líder: pedidos de quem já serve em outro lugar, ainda em andamento */}
      <SentLoansCard loans={sentLoans} userId={user.id} cancelAction={handleCancelLoan} />

      {/* Líder: minhas solicitações abertas */}
      {isLiderMinisterio && myOpenRequests.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="text-sm font-semibold text-gray-700 mb-3">Minhas Solicitações em Aberto ({myOpenRequests.length})</h2>
          <ul className="divide-y divide-gray-100">
            {myOpenRequests.map(req => {
              const pName = (req.people as { full_name: string } | null)?.full_name
              const rName = (req.ministry_roles as { name: string } | null)?.name
              return (
                <li key={req.id} className="py-2.5 flex items-start justify-between gap-2">
                  <p className="text-sm text-gray-700">
                    <span className="font-medium">{REQUEST_LABELS[req.request_type] ?? req.request_type}</span>
                    {pName && ` — ${pName}`}{rName && ` → ${rName}`}
                    {req.notes && <span className="text-gray-400 italic text-xs ml-1">&ldquo;{req.notes}&rdquo;</span>}
                  </p>
                  <form action={handleCancelRequest} className="flex-shrink-0">
                    <input type="hidden" name="request_id" value={req.id} />
                    <SubmitButton className="text-xs text-gray-400 hover:text-gray-700 transition-colors whitespace-nowrap">Cancelar</SubmitButton>
                  </form>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {/* Líder: transferências enviadas */}
      {isLiderMinisterio && (() => {
        const sent = transfers.filter(t => t.from_ministry_id === id && t.status !== 'cancelado')
        if (sent.length === 0) return null
        const STATUS_T: Record<string, { label: string; cls: string }> = {
          pendente_destino:  { label: 'Aguardando destino', cls: 'bg-yellow-100 text-yellow-700' },
          aceito_destino:    { label: 'Aceito, aguarda OK do DH', cls: 'bg-blue-100 text-blue-700' },
          rejeitado_destino: { label: 'Recusado pelo destino, DH decide', cls: 'bg-purple-100 text-purple-700' },
          rejeitado_dh:      { label: 'Recusado pelo DH', cls: 'bg-red-100 text-red-600' },
          efetivado:         { label: 'Efetivado', cls: 'bg-green-100 text-green-700' },
        }
        return (
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-3">Transferências Enviadas</h2>
            <ul className="space-y-2">
              {sent.map(t => {
                const st = STATUS_T[t.status] ?? { label: t.status, cls: 'bg-gray-100 text-gray-600' }
                const canCancel = ['pendente_destino', 'aceito_destino', 'rejeitado_destino'].includes(t.status)
                return (
                  <li key={t.id} className="border border-gray-100 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-800 truncate">{transferPersonMap.get(t.person_id) ?? '—'} → {transferDestName(t)}</p>
                      {!canCancel && <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${st.cls}`}>{st.label}</span>}
                    </div>
                    {canCancel && (
                      <form action={handleCancelTransfer} className="flex-shrink-0">
                        <input type="hidden" name="transfer_id" value={t.id} />
                        <ConfirmSubmitButton
                          title="Cancelar transferência?"
                          confirmMessage={`${transferPersonMap.get(t.person_id) ?? 'A pessoa'} continua na equipe e o pedido para ${transferDestName(t)} é encerrado. O líder de lá é avisado.`}
                          loadingLabel="Cancelando…"
                          className="text-xs text-gray-400 hover:text-red-500 transition-colors"
                        >
                          Cancelar
                        </ConfirmSubmitButton>
                      </form>
                    )}
                    {canCancel && (
                      <div className="basis-full">
                        <TransferProgress
                          status={t.status}
                          personName={transferPersonMap.get(t.person_id) ?? 'A pessoa'}
                          fromName={ministryName}
                          toName={transferDestName(t)}
                          viewer="origem"
                          dhNames={dhNames}
                          finalOnAccept={goesToDhUnit(t)}
                        />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })()}
    </main>
    </>
  )
}
