import { previewViewerId, isSimulatingRole } from '@/lib/role-preview'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import Link from '@/components/ui/PrefetchLink'
import { ScopeChip } from '@/components/ui/ScopeChip'
import { BedDouble } from 'lucide-react'
import { after } from 'next/server'
import { Header } from '@/components/layout/Header'
import { SearchBar } from '@/components/ui/SearchBar'
import { notFound, redirect } from 'next/navigation'
import { createReservation, updateReservationStatus, cancelReservation, cancelApprovedReservation, updateReservationFormSettings } from './actions'
import { getAvailableRoomsAnyDestination, cancelAllocation } from '../hospedagem/actions'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { getReservationRooms, notifyNewReservation, notifyReservationDecision } from '@/lib/reservations'
import { ReservationFormSettingsEditor } from './ReservationFormSettingsEditor'
import { ReservationDecisionButton, ReasonActionButton, type DecisionState, type ReservationInfo } from './ReviewActions'
import type { RoomOption } from './roomRanking'
import { parseRoomChoice, allocateReservationRoom } from './allocate'
import { isManagementRole, isOperationalManager, userHasAnyRole, HOSPEDAGEM_ROLES } from '@/lib/auth/permissions'
import { SubmitButton } from '@/components/ui/SubmitButton'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ tab?: string; msg?: string; q?: string; date_from?: string; date_to?: string; unidade?: string }>
}

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  pendente:  { label: 'Pendente',  cls: 'bg-yellow-100 text-yellow-700' },
  aprovada:  { label: 'Aprovada',  cls: 'bg-green-100 text-green-700' },
  rejeitada: { label: 'Rejeitada', cls: 'bg-red-100 text-red-600' },
  cancelada: { label: 'Cancelada', cls: 'bg-gray-100 text-gray-500' },
}

const RESERVATION_FORM_FIELDS = [
  { key: 'resource_description', defaultLabel: 'Espaço/quarto desejado', placeholder: 'Ex: Sala grande, quarto individual...' },
  { key: 'guests_count', defaultLabel: 'Nº de pessoas', placeholder: 'Ex: 2' },
  { key: 'guests_description', defaultLabel: 'Nome(s) do(s) hóspede(s) / participantes', placeholder: 'Ex: João da Silva - Missionário convidado' },
  { key: 'description', defaultLabel: 'Descrição / Motivo', placeholder: 'Contexto, finalidade, informações adicionais...' },
] as const

const CUSTOM_FIELD_TYPES = [
  { value: 'text', label: 'Aberto' },
  { value: 'textarea', label: 'Aberto longo' },
  { value: 'date', label: 'Data' },
  { value: 'number', label: 'Número' },
  { value: 'tel', label: 'Telefone' },
  { value: 'email', label: 'E-mail' },
  { value: 'boolean', label: 'Sim/Não' },
] as const

type ReservationFormFieldKey = typeof RESERVATION_FORM_FIELDS[number]['key']
type CustomFieldType = typeof CUSTOM_FIELD_TYPES[number]['value']
type ReservationFormField = { label: string; visible: boolean; required: boolean; placeholder: string }
type ReservationFormConfig = Record<ReservationFormFieldKey, ReservationFormField>
type CustomReservationField = { id: string; label: string; type: CustomFieldType; visible: boolean; required: boolean }
type ReservationFormSettings = { fixedFields: ReservationFormConfig; customFields: CustomReservationField[] }

const CUSTOM_FIELD_LIMIT = 10

function slugifyFieldId(value: string) {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return normalized || 'campo'
}

function isCustomFieldType(value: string): value is CustomFieldType {
  return CUSTOM_FIELD_TYPES.some(type => type.value === value)
}

function normalizeFormSettings(raw: unknown): ReservationFormSettings {
  const source = raw && typeof raw === 'object' ? raw as Record<string, Partial<ReservationFormField>> : {}
  const fixedFields = RESERVATION_FORM_FIELDS.reduce((acc, field) => {
    const saved = source[field.key] ?? {}
    acc[field.key] = {
      label: typeof saved.label === 'string' && saved.label.trim() ? saved.label.trim() : field.defaultLabel,
      visible: typeof saved.visible === 'boolean' ? saved.visible : true,
      required: typeof saved.required === 'boolean' ? saved.required : false,
      placeholder: field.placeholder,
    }
    return acc
  }, {} as ReservationFormConfig)

  const rawCustomFields = Array.isArray(source.custom_fields) ? source.custom_fields : []
  const seen = new Set<string>()
  const customFields = rawCustomFields.flatMap((field, index) => {
    if (!field || typeof field !== 'object') return []
    const item = field as Partial<CustomReservationField>
    const label = typeof item.label === 'string' ? item.label.trim() : ''
    if (!label) return []
    const type = typeof item.type === 'string' && isCustomFieldType(item.type) ? item.type : 'text'
    const baseId = typeof item.id === 'string' && item.id.trim() ? slugifyFieldId(item.id) : slugifyFieldId(label)
    let id = baseId
    if (seen.has(id)) id = `${baseId}_${index + 1}`
    seen.add(id)
    return [{
      id,
      label,
      type,
      visible: typeof item.visible === 'boolean' ? item.visible : true,
      required: typeof item.required === 'boolean' ? item.required : false,
    }]
  }).slice(0, CUSTOM_FIELD_LIMIT)

  return { fixedFields, customFields }
}

function fmt(d: string) {
  return new Date(d + 'T00:00:00').toLocaleDateString('pt-BR')
}

// Noites de estadia (o dia da saída não conta).
function nights(start: string, end: string) {
  const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).getTime()
  return Math.round((day(end) - day(start)) / 86_400_000)
}

// created_at/reviewed_at têm hora de verdade (timestamptz); check-in/check-out
// só têm dia (date) — não existe horário de estadia salvo no banco.
function fmtDateTime(d: string) {
  return new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

export default async function ReservasPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { tab = 'todas', msg, q, date_from, date_to, unidade } = await searchParams
  // "O contexto vai junto" (princípio 2): vindo de uma escola/ministério, só
  // os pedidos dela — ?unidade=escola:<id> | ministerio:<id>.
  const scopeMatch = unidade?.match(/^(escola|ministerio):([0-9a-f-]{36})$/i)
  const scope = scopeMatch ? { kind: scopeMatch[1] as 'escola' | 'ministerio', id: scopeMatch[2] } : null
  const scopeQs = scope ? `&unidade=${scope.kind}:${scope.id}` : ''

  const supabase = await createClient()

  const [{ data: { user } }, { data: org }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('organizations').select('id').eq('slug', slug).single(),
  ])
  if (!user || !org) notFound()

  const { role, preview, allRoles } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const viewerId        = previewViewerId(preview, user.id)
  const isManagement    = isManagementRole(role)
  const canWrite        = isOperationalManager(role)
  // Hospitalidade também vem de ministério com linked_role (líder/membro do
  // ministério Hospitalidade), papel extra ou acumulado — mesmo cálculo do
  // menu. Olhando só o papel principal, quem cuida da hospitalidade por
  // vínculo caía aqui como solicitante comum e não via pedido nenhum.
  const isHospitalidade = allRoles.includes('hospitalidade')
  const canEditForm     = userHasAnyRole(allRoles, HOSPEDAGEM_ROLES)
  const isLiderEted     = role === 'lider_eted'
  const isObreiroEted   = role === 'obreiro_eted'
  const isAluno         = role === 'aluno'
  const isAssociado     = role === 'associado'
  const isLiderMin      = role === 'lider_ministerio'
  const isObreiro       = role === 'obreiro_ministerio'

  if (!isManagement && !isHospitalidade && !isLiderEted && !isObreiroEted && !isAluno && !isAssociado && !isLiderMin && !isObreiro) notFound()

  // Consultas que só dependem do papel/aba: disparadas todas aqui, juntas;
  // cada bloco abaixo espera (await) só a sua, no ponto de uso.
  const canReview = isManagement || isHospitalidade
  const pFormSettings = Promise.resolve(supabase
    .from('reservation_form_settings')
    .select('fields')
    .eq('organization_id', org.id)
    .maybeSingle())
  const pFormOptions = isManagement
    ? Promise.all([
      supabase.from('ministries').select('id, name').eq('organization_id', org.id).eq('active', true).order('name'),
      supabase.from('schools').select('id, name').eq('organization_id', org.id).order('name'),
    ])
    : null
  const pReservations = (() => {
    let mine = supabase.from('reservations').select('*')
      .eq('organization_id', org.id).eq('requested_by', viewerId).order('created_at', { ascending: false })
    // Hospitalidade gerencia todo pedido (espaço e quarto), igual à gestão.
    let all = supabase.from('reservations').select('*').eq('organization_id', org.id).order('created_at', { ascending: false })
    if (scope) {
      const requesterType = scope.kind === 'escola' ? 'school' : 'ministry'
      mine = mine.eq('requester_type', requesterType).eq('requester_id', scope.id)
      all = all.eq('requester_type', requesterType).eq('requester_id', scope.id)
    }
    if (!canReview) return Promise.resolve(mine)
    return Promise.resolve(tab === 'espacos' ? all.eq('type', 'espaco') : tab === 'quartos' ? all.eq('type', 'quarto') : all)
  })()
  const pScopeName = scope
    ? supabase.from(scope.kind === 'escola' ? 'schools' : 'ministries').select('name')
      .eq('id', scope.id).eq('organization_id', org.id).maybeSingle()
    : Promise.resolve({ data: null as { name: string } | null })
  const pAllocRows = canReview
    ? (() => {
      let allocQuery = supabase.from('room_allocations')
        .select('id, room_id, bed_id, guest_name, guest_type, check_in, check_out, actual_check_in, actual_check_out, notes, status, created_at, rooms(name)')
        .eq('organization_id', org.id)
        .is('reservation_id', null)
        .in('status', ['confirmada', 'checkin'])
        .order('created_at', { ascending: false })
      if (tab === 'espacos') allocQuery = allocQuery.eq('id', 'no-match') // alocação de cama nunca é "espaço"
      return Promise.resolve(allocQuery)
    })()
    : null
  const pHistorico = canReview && tab === 'historico'
    ? (() => {
      let histResQuery = supabase.from('reservations').select('*').eq('organization_id', org.id).order('created_at', { ascending: false })
      if (date_from) histResQuery = histResQuery.gte('created_at', date_from)
      if (date_to) histResQuery = histResQuery.lte('created_at', `${date_to}T23:59:59`)
      let histAllocQuery = supabase.from('room_allocations')
        .select('id, room_id, bed_id, guest_name, guest_type, check_in, check_out, actual_check_in, actual_check_out, notes, status, created_at, rooms(name)')
        .eq('organization_id', org.id)
        .is('reservation_id', null)
        .order('created_at', { ascending: false })
      if (date_from) histAllocQuery = histAllocQuery.gte('created_at', date_from)
      if (date_to) histAllocQuery = histAllocQuery.lte('created_at', `${date_to}T23:59:59`)
      return Promise.all([histResQuery, histAllocQuery])
    })()
    : null

  // ── Contexto do solicitante ──────────────────────────────────────────────────
  let requesterType: 'ministry' | 'school' | 'person' = 'person'
  let requesterId: string | null = null
  let requesterLabel = ''

  if (isLiderMin) {
    const { data: lm } = preview?.ministryId
      ? await supabase
        .from('ministries')
        .select('id, name')
        .eq('id', preview.ministryId)
        .single()
        .then(result => ({ data: result.data ? { ministry_id: result.data.id, ministries: { name: result.data.name } } : null }))
      : await supabase
        .from('ministry_leaders').select('ministry_id, ministries(name)').eq('user_id', viewerId).single()
    if (lm) {
      requesterType  = 'ministry'
      requesterId    = lm.ministry_id
      requesterLabel = (lm.ministries as unknown as { name: string } | null)?.name ?? 'Ministério'
    }
  } else if (isLiderEted || isObreiroEted || isAluno) {
    const { data: sl } = preview?.schoolId
      ? await supabase
        .from('schools')
        .select('id, name')
        .eq('id', preview.schoolId)
        .single()
        .then(result => ({ data: result.data ? { school_id: result.data.id, schools: { name: result.data.name } } : null }))
      : await supabase
        .from('school_leaders').select('school_id, schools(name)').eq('user_id', viewerId).single()
    if (sl) {
      requesterType  = 'school'
      requesterId    = sl.school_id
      requesterLabel = (sl.schools as unknown as { name: string } | null)?.name ?? 'Escola'
    }
  } else if (isObreiro) {
    const { data: sp } = await supabase
      .from('staff_profiles').select('person_id, people(full_name)').eq('user_id', viewerId).single()
    if (sp?.person_id) {
      requesterId    = sp.person_id
      requesterLabel = (sp.people as unknown as { full_name: string } | null)?.full_name ?? 'Obreiro'
    }
  }

  // ── Para management: busca ministérios e escolas para o dropdown "Em nome de"
  type OptionItem = { id: string; name: string }
  let ministriesForForm: OptionItem[] = []
  let schoolsForForm: OptionItem[] = []

  if (isManagement) {
    const [{ data: mData }, { data: sData }] = await pFormOptions!
    ministriesForForm = (mData ?? []) as OptionItem[]
    schoolsForForm    = (sData ?? []) as OptionItem[]
  }

  const { data: formSettingsRaw } = await pFormSettings

  const formSettings = normalizeFormSettings((formSettingsRaw as { fields?: unknown } | null)?.fields)
  const formConfig = formSettings.fixedFields
  const customFields = formSettings.customFields

  // ── Fetch reservas ───────────────────────────────────────────────────────────
  type ResRow = {
    id: string; type: string; title: string; description: string | null
    requester_type: string; starts_at: string; ends_at: string
    guests_count: number | null; guests_description: string | null
    resource_description: string | null
    final_cost: number | null; status: string
    review_notes: string | null; created_at: string
    requested_by: string
    form_answers: Array<{ id: string; label: string; type: string; value: string }> | null
    reviewed_at?: string | null
    // Presentes só em linha "sintética" — cama alocada direto em Hospedagem/
    // Pendentes, sem ter nascido de um pedido em `reservations` (ver bloco
    // abaixo). Cancelar essa linha cancela a alocação, não uma reserva.
    allocationId?: string
    allocationRoomId?: string
    allocationBedId?: string | null
    allocationNotes?: string | null
    actualCheckIn?: string | null
    actualCheckOut?: string | null
  }

  let reservations: ResRow[] = []

  // Hospitalidade gerencia todo pedido (espaço e quarto), igual à gestão.
  {
    const { data } = await pReservations
    reservations = (data ?? []) as ResRow[]
  }

  // Uma cama pode ficar ocupada sem nunca ter passado por um pedido em
  // Reservas (alocada direto no mapa de camas de Hospedagem, ou resolvida
  // via Pendentes na admissão de aluno/obreiro) — pro revisor, essas linhas
  // entram na mesma lista (o hóspede pra quem tem check-in aguardando não
  // some só porque não veio de uma "reserva" formal).
  // Com filtro de unidade, só os pedidos dela (a cama alocada direto não tem unidade).
  const scopeName = (await pScopeName).data?.name ?? null
  if ((isManagement || isHospitalidade) && !scope) {
    const { data: allocRows } = await pAllocRows!

    const synthetic: ResRow[] = ((allocRows ?? []) as unknown as Array<{
      id: string; room_id: string; bed_id: string | null; guest_name: string; guest_type: string
      check_in: string; check_out: string; actual_check_in: string | null; actual_check_out: string | null
      notes: string | null; status: string; created_at: string
      rooms: { name: string } | null
    }>).map(a => ({
      id: `alloc-${a.id}`,
      type: 'quarto',
      title: a.guest_name,
      description: null,
      requester_type: 'person',
      starts_at: a.check_in,
      ends_at: a.check_out,
      guests_count: null,
      guests_description: a.guest_name,
      resource_description: [
        a.rooms?.name,
        a.status === 'checkin' ? 'hóspede em estadia' : 'aguardando check-in',
        'alocado direto (sem pedido formal)',
      ].filter(Boolean).join(' — '),
      final_cost: null,
      status: 'aprovada',
      review_notes: null,
      created_at: a.created_at,
      requested_by: '',
      form_answers: null,
      allocationId: a.id,
      allocationRoomId: a.room_id,
      allocationBedId: a.bed_id,
      allocationNotes: a.notes,
      actualCheckIn: a.actual_check_in,
      actualCheckOut: a.actual_check_out,
    }))

    reservations = [...reservations, ...synthetic]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  }

  // Busca por nome da reserva (título) ou nome do hóspede/participante —
  // pra achar rápido numa lista que pode crescer bastante.
  if (q?.trim()) {
    const needle = q.trim().toLowerCase()
    reservations = reservations.filter(r =>
      r.title.toLowerCase().includes(needle) ||
      r.guests_description?.toLowerCase().includes(needle) ||
      r.description?.toLowerCase().includes(needle)
    )
  }

  // ── Histórico completo (aba própria, só gestão) ─────────────────────────────
  // Junta TODO status (não só as ativas): reservas de qualquer status +
  // alocações diretas de qualquer status (incluindo já finalizadas/
  // canceladas) — as que já têm reservation_id ficam de fora daqui pra não
  // contar duas vezes o mesmo hóspede (a reserva já representa elas).
  let historico: ResRow[] = []
  const historicoStatusDetail: Record<string, string> = {
    confirmada: 'aguardando check-in',
    checkin: 'hóspede em estadia',
    checkout: 'estadia concluída',
    cancelada: 'cancelado',
  }
  if ((isManagement || isHospitalidade) && tab === 'historico') {
    const [{ data: histResRows }, { data: histAllocRows }] = await pHistorico!

    const histSynthetic: ResRow[] = ((histAllocRows ?? []) as unknown as Array<{
      id: string; room_id: string; bed_id: string | null; guest_name: string; guest_type: string
      check_in: string; check_out: string; actual_check_in: string | null; actual_check_out: string | null
      notes: string | null; status: string; created_at: string
      rooms: { name: string } | null
    }>).map(a => ({
      id: `alloc-${a.id}`,
      type: 'quarto',
      title: a.guest_name,
      description: null,
      requester_type: 'person',
      starts_at: a.check_in,
      ends_at: a.check_out,
      guests_count: null,
      guests_description: a.guest_name,
      resource_description: [a.rooms?.name, historicoStatusDetail[a.status], 'alocado direto (sem pedido formal)'].filter(Boolean).join(' — '),
      final_cost: null,
      status: a.status === 'cancelada' ? 'cancelada' : 'aprovada',
      review_notes: null,
      created_at: a.created_at,
      requested_by: '',
      form_answers: null,
      allocationId: a.id,
      allocationRoomId: a.room_id,
      allocationBedId: a.bed_id,
      allocationNotes: a.notes,
      actualCheckIn: a.actual_check_in,
      actualCheckOut: a.actual_check_out,
    }))

    historico = [...((histResRows ?? []) as ResRow[]), ...histSynthetic]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

    if (q?.trim()) {
      const needle = q.trim().toLowerCase()
      historico = historico.filter(r =>
        r.title.toLowerCase().includes(needle) ||
        r.guests_description?.toLowerCase().includes(needle) ||
        r.description?.toLowerCase().includes(needle)
      )
    }
  }

  const kpiTotal = historico.length
  const kpiCanceladas = historico.filter(r => r.status === 'cancelada').length
  const kpiRejeitadas = historico.filter(r => r.status === 'rejeitada').length
  const kpiAprovadas = historico.filter(r => r.status === 'aprovada').length
  const kpiTaxaCancelamento = kpiTotal > 0 ? Math.round((kpiCanceladas / kpiTotal) * 100) : 0

  const displayList = tab === 'historico' ? historico : reservations
  // Histórico é relatório — só leitura, sem botão de aprovar/rejeitar/cancelar
  // (a mesma reserva continua gerenciável normalmente pelas outras abas).
  const isHistoricoView = tab === 'historico'

  // Quarto/cama que a hospitalidade definiu ao concluir — é o que quem pediu
  // vê como "reserva marcada". Só reserva aprovada tem alocação ligada.
  const roomByReservation = await getReservationRooms(
    createAdminClient(),
    displayList.filter(r => !r.allocationId && r.status === 'aprovada').map(r => r.id),
  )

  const isReviewer = canWrite || isHospitalidade
  // Revisor por vínculo (ex.: líder do ministério Hospitalidade) mantém o
  // formulário do próprio ministério/escola — antes ele sumia ao virar revisor.
  // No "Visualizar como: Obreiro" o formulário aparece, mas não grava (sem solicitante).
  const canRequest = canWrite || !!requesterId || (isObreiro && isSimulatingRole(preview))

  // ── Server actions ───────────────────────────────────────────────────────────

  const handleCreate = async (formData: FormData) => {
    'use server'
    const type  = formData.get('type')
    const title = (formData.get('title') as string).trim()
    if (!title) return
    // Tipo sem escolha (o select começa vazio, ver form) — sem isso um pedido
    // de quarto podia sair como "Espaço" só por ser a 1ª opção.
    if (type !== 'espaco' && type !== 'quarto') redirect(`/${slug}/reservas?msg=campos_obrigatorios`)

    const missingRequired = RESERVATION_FORM_FIELDS.some(field => {
      const config = formConfig[field.key]
      if (!config.visible || !config.required) return false
      return !String(formData.get(field.key) ?? '').trim()
    }) || customFields.some(field => {
      if (!field.visible || !field.required) return false
      return !String(formData.get(`custom_${field.id}`) ?? '').trim()
    })
    if (missingRequired) redirect(`/${slug}/reservas?msg=campos_obrigatorios`)

    const formAnswers = customFields
      .filter(field => field.visible)
      .map(field => ({
        id: field.id,
        label: field.label,
        type: field.type,
        value: String(formData.get(`custom_${field.id}`) ?? '').trim(),
      }))
      .filter(answer => answer.value)

    let finalRequesterType: 'ministry' | 'school' | 'person' = requesterType
    let finalRequesterId = requesterId

    // Management seleciona a entidade via "requester_ref" (ex: "ministry:uuid")
    const requesterRef = formData.get('requester_ref') as string | null
    if (requesterRef && requesterRef.includes(':')) {
      const colonIdx = requesterRef.indexOf(':')
      const refType  = requesterRef.slice(0, colonIdx)
      const refId    = requesterRef.slice(colonIdx + 1)
      if (refType === 'ministry') { finalRequesterType = 'ministry'; finalRequesterId = refId }
      else if (refType === 'school') { finalRequesterType = 'school'; finalRequesterId = refId }
    }

    if (!finalRequesterId) return

    const startsAt = formData.get('starts_at') as string
    const endsAt   = formData.get('ends_at') as string
    await createReservation({
      organizationId:      org.id,
      type,
      title,
      description:         (formData.get('description') as string) || null,
      requesterType:       finalRequesterType,
      requesterId:         finalRequesterId,
      requestedBy:         user.id,
      startsAt,
      endsAt,
      resourceDescription: (formData.get('resource_description') as string) || null,
      guestsCount:         formData.get('guests_count') ? Number(formData.get('guests_count')) : null,
      guestsDescription:   (formData.get('guests_description') as string) || null,
      formAnswers,
    })

    // Avisa a hospitalidade depois da resposta — quem pediu não espera o push.
    const onBehalfOf = [...ministriesForForm, ...schoolsForForm].find(item => item.id === finalRequesterId)?.name
    after(() => notifyNewReservation({
      organizationId: org.id,
      slug,
      createdBy: user.id,
      requesterLabel: onBehalfOf ?? requesterLabel,
      type,
      title,
      startsAt,
      endsAt,
    }))
    redirect(`/${slug}/reservas?msg=criada`)
  }

  const handleUpdateFormSettings = async (formData: FormData) => {
    'use server'
    if (!canEditForm) return

    const fields = RESERVATION_FORM_FIELDS.reduce((acc, field) => {
      const label = String(formData.get(`${field.key}_label`) ?? '').trim()
      acc[field.key] = {
        label: label || field.defaultLabel,
        visible: formData.get(`${field.key}_visible`) === 'on',
        required: formData.get(`${field.key}_required`) === 'on',
      }
      return acc
    }, {} as Record<string, unknown>)

    const custom_fields = Array.from({ length: CUSTOM_FIELD_LIMIT }, (_, index) => {
      const previousId = String(formData.get(`custom_field_${index}_id`) ?? '').trim()
      const label = String(formData.get(`custom_field_${index}_label`) ?? '').trim()
      const rawType = String(formData.get(`custom_field_${index}_type`) ?? 'text')
      if (!label) return null
      return {
        id: previousId.startsWith('novo_') ? `${slugifyFieldId(label)}_${index + 1}` : slugifyFieldId(previousId || label),
        label,
        type: isCustomFieldType(rawType) ? rawType : 'text',
        visible: formData.get(`custom_field_${index}_visible`) === 'on',
        required: formData.get(`custom_field_${index}_required`) === 'on',
      }
    }).filter(Boolean)

    fields.custom_fields = custom_fields

    await updateReservationFormSettings({
      organizationId: org.id,
      fields,
      updatedBy: user.id,
    })
    redirect(`/${slug}/reservas?msg=formulario_atualizado`)
  }

  // Vaga ocupada no meio tempo volta como erro pro diálogo (que recarrega a
  // lista); sucesso redireciona.
  const roomTakenError = 'Esse quarto/cama acabou de ser ocupado nessas datas. A lista foi atualizada: escolha outra opção.'

  const handleApprove = async (_state: DecisionState, formData: FormData): Promise<DecisionState> => {
    'use server'
    if (!isReviewer) return null
    const reservationId = formData.get('reservation_id') as string
    const costRaw = formData.get('final_cost') as string

    const { data: resv } = await createAdminClient().from('reservations')
      .select('title, type, guests_description, starts_at, ends_at, status')
      .eq('id', reservationId).eq('organization_id', org.id).single()
    // Já concluída por outra pessoa da equipe (duas abas abertas): não aloca
    // de novo nem troca o status por cima.
    if (!resv || resv.status !== 'pendente') redirect(`/${slug}/reservas?tab=${tab}`)

    // Quarto inteiro ou camas escolhidos no diálogo — podem ser outros que não
    // os do pedido. Aloca ANTES de aprovar: se a vaga foi ocupada nesse meio
    // tempo, a reserva continua pendente em vez de ficar aprovada sem quarto.
    // "Decidir depois" (sem escolha) só aprova.
    const choice = resv.type === 'quarto' ? parseRoomChoice(formData) : null
    if (choice) {
      const allocated = await allocateReservationRoom({
        organizationId: org.id,
        reservationId,
        choice,
        guestName: resv.guests_description?.trim() || resv.title,
        checkIn: resv.starts_at.split('T')[0],
        checkOut: resv.ends_at.split('T')[0],
        createdBy: user.id,
      })
      if (!allocated) return { error: roomTakenError }
    }

    await updateReservationStatus(
      reservationId,
      'aprovada',
      user.id,
      (formData.get('review_notes') as string) || null,
      costRaw ? parseFloat(costRaw) : null,
    )
    after(() => notifyReservationDecision({ reservationId, slug, actorId: user.id }))
    redirect(`/${slug}/reservas?tab=${tab}&msg=aprovada`)
  }

  // Define ou troca o quarto de uma reserva já aprovada ("Decidir depois" no
  // aprovar, ou mudança de planos). Aloca o novo antes de liberar o antigo:
  // se a vaga nova não estiver mais livre, nada muda.
  const handleAssignRoom = async (_state: DecisionState, formData: FormData): Promise<DecisionState> => {
    'use server'
    if (!isReviewer) return null
    const reservationId = formData.get('reservation_id') as string
    const choice = parseRoomChoice(formData)
    const admin = createAdminClient()
    const { data: resv } = await admin.from('reservations')
      .select('title, type, guests_description, starts_at, ends_at, status')
      .eq('id', reservationId).eq('organization_id', org.id).single()
    if (!choice || !resv || resv.status !== 'aprovada' || resv.type !== 'quarto') redirect(`/${slug}/reservas?tab=${tab}`)

    const { data: previous } = await admin.from('room_allocations')
      .select('id, bed_id, status')
      .eq('reservation_id', reservationId)
      .in('status', ['confirmada', 'checkin'])
    // Hóspede já em estadia: mudar de quarto é com Hospedagem (o check-in vai junto).
    if ((previous ?? []).some(a => a.status === 'checkin')) {
      return { error: 'O hóspede já fez check-in: a troca de quarto é feita em Hospedagem.' }
    }

    const allocated = await allocateReservationRoom({
      organizationId: org.id,
      reservationId,
      choice,
      guestName: resv.guests_description?.trim() || resv.title,
      checkIn: resv.starts_at.split('T')[0],
      checkOut: resv.ends_at.split('T')[0],
      createdBy: user.id,
    })
    if (!allocated) return { error: roomTakenError }
    for (const allocation of previous ?? []) {
      await cancelAllocation({ id: allocation.id, organizationId: org.id, bedId: allocation.bed_id })
    }

    after(() => notifyReservationDecision({ reservationId, slug, actorId: user.id, roomChanged: true }))
    redirect(`/${slug}/reservas?tab=${tab}&msg=quarto_salvo`)
  }

  // Quartos/camas livres na janela da reserva, buscados só quando o diálogo
  // de aprovar/definir quarto abre — antes era uma busca por cartão pendente
  // a cada carregamento da página, e a lista ainda podia estar velha na hora
  // de escolher.
  const loadRoomOptions = async (reservationId: string): Promise<RoomOption[]> => {
    'use server'
    if (!isReviewer) return []
    const { data: resv } = await createAdminClient().from('reservations')
      .select('starts_at, ends_at')
      .eq('id', reservationId).eq('organization_id', org.id).single()
    if (!resv) return []
    const rooms = await getAvailableRoomsAnyDestination({
      organizationId: org.id,
      checkIn: resv.starts_at.split('T')[0],
      checkOut: resv.ends_at.split('T')[0],
    })
    return rooms.map(room => ({
      id: room.roomId,
      name: room.roomName,
      place: [room.blockName, room.floorName].filter(Boolean).join(' · ') || null,
      gender: room.genderConstraint,
      totalBeds: room.totalBeds,
      wholeRoomAvailable: room.wholeRoomAvailable,
      beds: room.availableBeds,
    }))
  }

  const handleReject = async (formData: FormData) => {
    'use server'
    if (!isReviewer) return
    const reservationId = formData.get('reservation_id') as string
    const { data: resv } = await createAdminClient().from('reservations')
      .select('status').eq('id', reservationId).eq('organization_id', org.id).single()
    if (resv?.status !== 'pendente') redirect(`/${slug}/reservas?tab=${tab}`)
    await updateReservationStatus(
      reservationId,
      'rejeitada',
      user.id,
      (formData.get('review_notes') as string) || null,
      null,
    )
    after(() => notifyReservationDecision({ reservationId, slug, actorId: user.id }))
    redirect(`/${slug}/reservas?tab=${tab}&msg=recusada`)
  }

  const handleCancel = async (formData: FormData) => {
    'use server'
    await cancelReservation(formData.get('reservation_id') as string, user.id)
    redirect(`/${slug}/reservas`)
  }

  const handleReviewerCancel = async (formData: FormData) => {
    'use server'
    if (!isReviewer) return
    const reservationId = formData.get('reservation_id') as string
    await cancelApprovedReservation(
      reservationId,
      org.id,
      user.id,
      (formData.get('review_notes') as string) || null,
    )
    after(() => notifyReservationDecision({ reservationId, slug, actorId: user.id }))
    redirect(`/${slug}/reservas?tab=${tab}`)
  }

  // Cancela uma linha "sintética" (cama alocada direto, sem reserva por
  // trás) — mesma ação já usada no detalhe do quarto em Hospedagem, só
  // acessível também aqui, que é onde o revisor está procurando.
  const handleCancelAllocationDirect = async (formData: FormData) => {
    'use server'
    await cancelAllocation({
      id: formData.get('allocation_id') as string,
      organizationId: org.id,
      bedId: (formData.get('bed_id') as string) || null,
      reason: (formData.get('reason') as string) || null,
    })
    redirect(`/${slug}/reservas?tab=${tab}`)
  }

  const msgInfo: Record<string, string> = {
    criada: 'Solicitação enviada. A equipe responsável será notificada.',
    formulario_atualizado: 'Formulário de reservas atualizado.',
    campos_obrigatorios: 'Preencha todos os campos obrigatórios do formulário.',
    aprovada: 'Reserva aprovada. Quem pediu já vê a reserva confirmada.',
    recusada: 'Pedido recusado.',
    quarto_salvo: 'Quarto salvo na reserva.',
  }
  const isWarningMsg = msg === 'campos_obrigatorios'

  return (
    <>
      <Header
        title="Reservas"
        actions={
          (isManagement || isHospitalidade) && (
            <Link
              href={`/${slug}/hospedagem`}
              className="text-sm text-gray-300 hover:text-white px-3 py-2 rounded-lg hover:bg-white/10 transition-colors"
            >
              Mapa de quartos →
            </Link>
          )
        }
      />
      <main className="p-4 md:p-6 space-y-6">
        <div className="max-w-3xl mx-auto space-y-6">

        {msg && msgInfo[msg] && (
          <div className={`border rounded-lg px-4 py-3 text-sm ${isWarningMsg ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-blue-50 border-blue-200 text-blue-700'}`}>
            {msgInfo[msg]}
          </div>
        )}

        {scope && (
          <ScopeChip
            label={scopeName ?? (scope.kind === 'escola' ? 'Escola' : 'Ministério')}
            backHref={`/${slug}/${scope.kind === 'escola' ? 'escolas' : 'ministerios'}/${scope.id}`}
            clearHref={`?tab=${tab}`}
            clearLabel="Ver todas"
          />
        )}

        {canEditForm && (
          <ReservationFormSettingsEditor
            action={handleUpdateFormSettings}
            fixedFields={RESERVATION_FORM_FIELDS.map(field => ({
              key: field.key,
              defaultLabel: field.defaultLabel,
              label: formConfig[field.key].label,
              visible: formConfig[field.key].visible,
              required: formConfig[field.key].required,
            }))}
            customFields={customFields}
            limit={CUSTOM_FIELD_LIMIT}
          />
        )}

        {/* Tabs — gestão e hospitalidade gerenciam todo pedido (espaço e quarto). */}
        {(isManagement || isHospitalidade) && (
          <div className="flex gap-1 bg-gray-100 rounded-lg p-1 w-fit max-w-full overflow-x-auto">
            {[['todas', 'Todas'], ['espacos', 'Espaços'], ['quartos', 'Quartos'], ['historico', 'Histórico']].map(([key, label]) => (
              <a key={key} href={`?tab=${key}${scopeQs}`}
                className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${tab === key ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>
                {label}
              </a>
            ))}
          </div>
        )}

        {/* Histórico: resumo + filtro de período */}
        {(isManagement || isHospitalidade) && tab === 'historico' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white rounded-xl border border-gray-200 p-3">
                <p className="text-xl font-bold text-gray-900">{kpiTotal}</p>
                <p className="text-[10px] text-gray-400 font-medium">Total no período</p>
              </div>
              <div className="bg-white rounded-xl border border-gray-200 p-3">
                <p className="text-xl font-bold text-green-600">{kpiAprovadas}</p>
                <p className="text-[10px] text-gray-400 font-medium">Aprovadas</p>
              </div>
              <div className="bg-white rounded-xl border border-gray-200 p-3">
                <p className="text-xl font-bold text-gray-500">{kpiCanceladas + kpiRejeitadas}</p>
                <p className="text-[10px] text-gray-400 font-medium">Canceladas/Rejeitadas</p>
              </div>
              <div className="bg-white rounded-xl border border-gray-200 p-3">
                <p className="text-xl font-bold text-red-500">{kpiTaxaCancelamento}%</p>
                <p className="text-[10px] text-gray-400 font-medium">Taxa de cancelamento</p>
              </div>
            </div>

            <form className="flex flex-wrap items-end gap-2 bg-white rounded-xl border border-gray-200 p-3">
              <input type="hidden" name="tab" value="historico" />
              {scope && <input type="hidden" name="unidade" value={`${scope.kind}:${scope.id}`} />}
              {q && <input type="hidden" name="q" value={q} />}
              <div>
                <label className="block text-[10px] font-medium text-gray-500 mb-1">De</label>
                <input type="date" name="date_from" defaultValue={date_from ?? ''}
                  className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-400" />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-gray-500 mb-1">Até</label>
                <input type="date" name="date_to" defaultValue={date_to ?? ''}
                  className="border border-gray-300 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-brand-400" />
              </div>
              <button type="submit" className="px-4 py-1.5 bg-brand-500 hover:bg-brand-600 text-white text-xs font-medium rounded-lg transition-colors">
                Filtrar
              </button>
              {(date_from || date_to) && (
                <a href={`?tab=historico${scopeQs}`} className="text-xs text-gray-500 hover:text-gray-700 px-2 py-1.5">Limpar</a>
              )}
            </form>
          </div>
        )}

        {/* Formulário de nova reserva — colapsado atrás de um botão "+", igual ao padrão de Solicitações */}
        {canRequest && (
          <details className="group bg-white rounded-xl border border-gray-200 overflow-hidden [&_summary::-webkit-details-marker]:hidden">
            <summary className="cursor-pointer list-none px-5 py-3 flex items-center justify-between text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors">
              <span className="flex items-center gap-2">
                <span className="text-brand-500 font-semibold">+</span> Nova reserva
                {!canWrite && requesterLabel && <span className="text-xs text-gray-400 font-normal">({requesterLabel})</span>}
              </span>
              <span className="text-xs text-gray-400 group-open:hidden">abrir</span>
              <span className="hidden text-xs text-gray-400 group-open:inline">fechar</span>
            </summary>
            <form action={handleCreate} className="border-t border-gray-100 px-5 pb-5 pt-4 space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                {/* Management: seleciona a entidade solicitante */}
                {canWrite && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-gray-600 mb-1">Em nome de *</label>
                    <select name="requester_ref" required
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400">
                      <option value="">Selecione a entidade solicitante...</option>
                      {ministriesForForm.length > 0 && (
                        <optgroup label="Ministérios">
                          {ministriesForForm.map(m => (
                            <option key={m.id} value={`ministry:${m.id}`}>{m.name}</option>
                          ))}
                        </optgroup>
                      )}
                      {schoolsForForm.length > 0 && (
                        <optgroup label="Escolas">
                          {schoolsForForm.map(s => (
                            <option key={s.id} value={`school:${s.id}`}>{s.name}</option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Tipo</label>
                  <select name="type" required defaultValue={isObreiro ? 'quarto' : ''}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400">
                    {!isObreiro && <option value="" disabled>Selecione…</option>}
                    {!isObreiro && <option value="espaco">Espaço (evento, reunião)</option>}
                    <option value="quarto">Quarto (hóspede/visitante)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Título / Evento *</label>
                  <input name="title" required placeholder="Ex: Reunião de avaliação"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Data de início *</label>
                  <input name="starts_at" type="date" required
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Data de fim / saída *</label>
                  <input name="ends_at" type="date" required
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                </div>
                {formConfig.resource_description.visible && (
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      {formConfig.resource_description.label}{formConfig.resource_description.required && ' *'}
                    </label>
                    <input name="resource_description" required={formConfig.resource_description.required} placeholder={formConfig.resource_description.placeholder}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                  </div>
                )}
                {formConfig.guests_count.visible && (
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      {formConfig.guests_count.label}{formConfig.guests_count.required && ' *'}
                    </label>
                    <input name="guests_count" type="number" min="1" required={formConfig.guests_count.required} placeholder={formConfig.guests_count.placeholder}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                  </div>
                )}
                {formConfig.guests_description.visible && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      {formConfig.guests_description.label}{formConfig.guests_description.required && ' *'}
                    </label>
                    <input name="guests_description" required={formConfig.guests_description.required} placeholder={formConfig.guests_description.placeholder}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                  </div>
                )}
                {formConfig.description.visible && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      {formConfig.description.label}{formConfig.description.required && ' *'}
                    </label>
                    <textarea name="description" rows={2} required={formConfig.description.required} placeholder={formConfig.description.placeholder}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 resize-none" />
                  </div>
                )}
                {customFields.filter(field => field.visible).map(field => {
                  const fieldName = `custom_${field.id}`
                  const label = `${field.label}${field.required ? ' *' : ''}`

                  if (field.type === 'textarea') {
                    return (
                      <div key={field.id} className="sm:col-span-2">
                        <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
                        <textarea name={fieldName} rows={2} required={field.required}
                          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 resize-none" />
                      </div>
                    )
                  }

                  if (field.type === 'boolean') {
                    return (
                      <div key={field.id}>
                        <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
                        <select name={fieldName} required={field.required}
                          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400">
                          <option value="">Selecione...</option>
                          <option value="Sim">Sim</option>
                          <option value="Não">Não</option>
                        </select>
                      </div>
                    )
                  }

                  return (
                    <div key={field.id}>
                      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
                      <input name={fieldName} type={field.type} required={field.required}
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
                    </div>
                  )
                })}
              </div>
              <SubmitButton
                className="w-full px-4 py-2 bg-brand-500 hover:bg-brand-600 text-white text-sm font-medium rounded-lg transition-colors">
                Enviar Solicitação
              </SubmitButton>
            </form>
          </details>
        )}
        </div>

        {/* Lista de reservas */}
        <div className="max-w-3xl mx-auto">
          <SearchBar placeholder="Buscar por nome da reserva ou do hóspede..." />
        </div>

        {displayList.length === 0 ? (
          <div className="text-center py-12 text-gray-400 text-sm">
            {q?.trim() ? `Nada encontrado para "${q}".` : tab === 'historico' ? 'Nada no período selecionado.' : isReviewer ? 'Nenhuma reserva encontrada.' : 'Você ainda não fez nenhuma solicitação.'}
          </div>
        ) : (
          <ul className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
            {displayList.map(r => {
              const st       = STATUS_LABELS[r.status] ?? STATUS_LABELS.pendente
              const typeLabel = r.type === 'espaco' ? 'Espaço' : 'Quarto'
              const isPending = r.status === 'pendente'
              const formAnswers = Array.isArray(r.form_answers) ? r.form_answers.filter(answer => answer.value) : []
              const room = roomByReservation.get(r.id)
              // Troca de quarto com hóspede já em estadia é com Hospedagem.
              const canChangeRoom = r.type === 'quarto' && !room?.checkedIn
              const stayNights = r.type === 'quarto' ? nights(r.starts_at, r.ends_at) : 0
              const info: ReservationInfo = {
                id: r.id,
                title: r.title,
                type: r.type === 'espaco' ? 'espaco' : 'quarto',
                period: `${fmt(r.starts_at)} → ${fmt(r.ends_at)}${stayNights > 0 ? ` · ${stayNights} ${stayNights === 1 ? 'noite' : 'noites'}` : ''}`,
                guestsCount: r.guests_count,
                guestsDescription: r.guests_description,
                requested: r.resource_description,
              }
              return (
                <li key={r.id} className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="text-xs font-medium bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">
                          {typeLabel}
                        </span>
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${st.cls}`}>
                          {st.label}
                        </span>
                      </div>
                      <p className="font-medium text-gray-900">{r.title}</p>
                      {r.description && <p className="text-sm text-gray-500 mt-0.5">{r.description}</p>}
                    </div>
                    <p className="text-xs text-gray-400 whitespace-nowrap flex-shrink-0">
                      {fmt(r.starts_at)} → {fmt(r.ends_at)}
                    </p>
                  </div>

                  <div className="text-xs text-gray-500 space-y-0.5">
                    <p className="text-gray-400">Criada em: {fmtDateTime(r.created_at)}</p>
                    {r.reviewed_at && (
                      <p className="text-gray-400">
                        {r.status === 'cancelada' ? 'Cancelada em' : r.status === 'rejeitada' ? 'Recusada em' : 'Avaliada em'}: {fmtDateTime(r.reviewed_at)}
                      </p>
                    )}
                    {r.resource_description && <p>Local: {r.resource_description}</p>}
                    {room && (
                      <p className="!mt-1.5 flex items-center gap-1.5 rounded-lg bg-green-50 px-2.5 py-1.5 font-medium text-green-700">
                        <BedDouble className="size-3.5 shrink-0" /> Quarto definido: {room.label}
                      </p>
                    )}
                    {r.guests_count != null && <p>Pessoas: {r.guests_count}</p>}
                    {r.guests_description && <p>Hóspedes/participantes: {r.guests_description}</p>}
                    {formAnswers.map(answer => (
                      <p key={answer.id}>{answer.label}: {answer.value}</p>
                    ))}
                    {r.final_cost != null && (
                      <p className="text-green-700 font-medium">Custo aprovado: R$ {r.final_cost.toFixed(2)}</p>
                    )}
                    {(r.actualCheckIn || r.actualCheckOut) && (
                      <p>Check-in/checkout real: {r.actualCheckIn ? fmt(r.actualCheckIn) : '—'} → {r.actualCheckOut ? fmt(r.actualCheckOut) : '—'}</p>
                    )}
                    {r.review_notes && (
                      <p className="italic text-gray-400">
                        {r.status === 'cancelada' ? 'Motivo do cancelamento' : r.status === 'rejeitada' ? 'Motivo da recusa' : 'Recado'}: &ldquo;{r.review_notes}&rdquo;
                      </p>
                    )}
                    {r.allocationNotes && (
                      <p className="italic text-gray-400">Observações: &ldquo;{r.allocationNotes}&rdquo;</p>
                    )}
                  </div>

                  {/* Aprovar/Recusar (revisor) — cada um abre o próprio diálogo */}
                  {isReviewer && isPending && !isHistoricoView && (
                    <div className="border-t border-gray-100 pt-3 grid grid-cols-2 gap-2">
                      <ReasonActionButton
                        action={handleReject}
                        hidden={{ reservation_id: r.id }}
                        fieldName="review_notes"
                        label="Recusar"
                        title="Recusar pedido"
                        subtitle={r.title}
                        hint="Quem pediu vê o motivo junto com a recusa."
                        confirmLabel="Recusar pedido"
                        pendingText="Recusando…"
                      />
                      <ReservationDecisionButton variant="aprovar" reservation={info} action={handleApprove}
                        loadRooms={loadRoomOptions} label="Aprovar" tone="approve" />
                    </div>
                  )}

                  {/* Reserva aprovada (revisor): definir/trocar quarto ou cancelar */}
                  {isReviewer && r.status === 'aprovada' && !r.allocationId && !isHistoricoView && (
                    <div className={`border-t border-gray-100 pt-3 grid gap-2 ${canChangeRoom ? 'grid-cols-2' : 'grid-cols-1'}`}>
                      {canChangeRoom && (
                        <ReservationDecisionButton key={room?.label ?? 'sem-quarto'} variant="quarto" reservation={info} action={handleAssignRoom}
                          loadRooms={loadRoomOptions} currentRoom={room?.label ?? null}
                          label={room ? 'Trocar quarto' : 'Definir quarto'} tone="brand" />
                      )}
                      <ReasonActionButton
                        action={handleReviewerCancel}
                        hidden={{ reservation_id: r.id }}
                        fieldName="review_notes"
                        label="Cancelar reserva"
                        title="Cancelar reserva"
                        subtitle={r.title}
                        hint={room ? 'O quarto é liberado e quem pediu vê o motivo.' : 'Quem pediu vê o motivo junto com o cancelamento.'}
                        confirmLabel="Cancelar reserva"
                        pendingText="Cancelando…"
                      />
                    </div>
                  )}

                  {/* Cancelar (revisor, cama alocada direto — sem reserva por trás) */}
                  {isReviewer && r.allocationId && !isHistoricoView && (
                    <div className="border-t border-gray-100 pt-3">
                      <ReasonActionButton
                        action={handleCancelAllocationDirect}
                        hidden={{ allocation_id: r.allocationId, bed_id: r.allocationBedId ?? '' }}
                        fieldName="reason"
                        label="Cancelar alocação"
                        title="Cancelar alocação"
                        subtitle={r.title}
                        hint="A cama é liberada na hora."
                        confirmLabel="Cancelar alocação"
                        pendingText="Cancelando…"
                      />
                    </div>
                  )}

                  {/* Cancelar (solicitante) */}
                  {!isReviewer && isPending && r.requested_by === user.id && (
                    <div className="border-t border-gray-100 pt-2">
                      <form action={handleCancel}>
                        <input type="hidden" name="reservation_id" value={r.id} />
                        <SubmitButton className="text-xs text-gray-400 hover:text-red-500 transition-colors">
                          Cancelar solicitação
                        </SubmitButton>
                      </form>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </main>
    </>
  )
}
