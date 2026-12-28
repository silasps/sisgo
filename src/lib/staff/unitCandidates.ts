import { createAdminClient } from '@/lib/supabase/admin'
import { isFriendReferenceRequired } from '@/lib/staff/friendReference'
import type { UnitRef } from '@/lib/staff-loans'
import { obreiroStagesFrom, type Stage } from '@/components/inscricoes/pipelineStages'

// "Candidatos em andamento" no Quadro de Obreiros (escolas/[id]/equipe e
// ministerios/[id]/equipe): quem se inscreveu pra servir NESTA unidade e
// ainda está no processo seletivo. Antes isso só existia em /inscricoes — o
// líder divulgava o link de inscrição no Quadro de Obreiros e não via em
// lugar nenhum dali quem tinha respondido. "Processos em andamento" não
// cobre esse caso: lá é só movimentação de quem JÁ serve (lib/processes).
//
// Mesmas regras de montagem/dedup de inscricoes/page.tsx, pra a lista daqui
// bater com o que aparece lá:
//   • pré-inscrição (staff_interest_forms) aparece até a candidatura ser
//     enviada — a partir daí quem representa a pessoa é a candidatura;
//   • candidatura (staff_applications) em rascunho não aparece (a
//     pré-inscrição já mostra, ou é cadastro de obreiro já ativo do import);
//   • nada finalizado (mesma lista de isFinalizado em /inscricoes).

const FINAL_STATUSES = ['convertido', 'aprovado', 'descartado', 'reprovado', 'cancelado', 'excluido']
const FINAL_FILTER = `(${FINAL_STATUSES.map(s => `"${s}"`).join(',')})`
const SENT_APP_STATUSES = ['enviado', 'em_analise', 'aprovado']

export type UnitCandidate = {
  /** id do card em /inscricoes (pré-inscrição ou candidatura) — usado no ?highlight=. */
  id: string
  name: string
  kind: 'pre_inscricao' | 'candidatura'
  /** Só na fase de contato inicial; depois as etapas já contam a história. */
  statusLabel: string | null
  stages: Stage[]
  createdAt: string
  daysOpen: number
  /** Líder/DH mandou o formulário direto (sem a pessoa passar pela pré-inscrição pública). */
  directInvite: boolean
  href: string
}

const daysAgo = (d: string) => Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)
const hasFormData = (fd: Record<string, unknown> | null) => fd !== null && Object.keys(fd).length > 1

export async function getOpenStaffCandidatesForUnit(orgId: string, slug: string, unit: UnitRef): Promise<UnitCandidate[]> {
  const db = createAdminClient()

  // Escola vinculada a ministério (linked_ministry_id) é o mesmo time: o
  // candidato pode ter chegado pelo link da escola (school_id) ou pelo do
  // ministério (ministry_id) — as duas telas mostram os dois.
  let schoolId: string | null = unit.type === 'school' ? unit.id : null
  let ministryId: string | null = unit.type === 'ministry' ? unit.id : null
  if (unit.type === 'school') {
    const { data } = await db.from('schools').select('linked_ministry_id').eq('id', unit.id).maybeSingle()
    ministryId = data?.linked_ministry_id ?? null
  } else {
    const { data } = await db.from('schools').select('id').eq('linked_ministry_id', unit.id).maybeSingle()
    schoolId = data?.id ?? null
  }
  const unitFilter = [schoolId && `school_id.eq.${schoolId}`, ministryId && `ministry_id.eq.${ministryId}`].filter(Boolean).join(',')

  type InterestRaw = {
    id: string; full_name: string; status: string; created_at: string; created_by: string | null
    staff_applications: { id: string; status: string; form_data: Record<string, unknown> | null }[] | null
  }
  type AppRaw = {
    id: string; interest_form_id: string | null; status: string; applied_at: string
    pastor_reference_skip_reason: string | null; amigo_reference_skip_reason: string | null; hospedagem_skip_reason: string | null
    people: { full_name: string } | null
  }

  const [amigoRequired, { data: interestRaw }, { data: appRaw }] = await Promise.all([
    isFriendReferenceRequired(db, orgId),
    db.from('staff_interest_forms')
      .select('id, full_name, status, created_at, created_by, staff_applications(id, status, form_data)')
      .eq('organization_id', orgId)
      .or(unitFilter)
      .not('status', 'in', FINAL_FILTER),
    db.from('staff_applications')
      .select('id, interest_form_id, status, applied_at, pastor_reference_skip_reason, amigo_reference_skip_reason, hospedagem_skip_reason, people(full_name)')
      .eq('organization_id', orgId)
      .or(unitFilter)
      .not('status', 'in', FINAL_FILTER),
  ])

  const interests = ((interestRaw ?? []) as unknown as InterestRaw[]).map(r => {
    const apps = r.staff_applications ?? []
    const appRow = apps.find(a => SENT_APP_STATUSES.includes(a.status)) ?? apps.find(a => a.status === 'rascunho')
    return { r, appRow, appSent: !!appRow && SENT_APP_STATUSES.includes(appRow.status) }
  }).filter(x => !x.appSent)
  // Rascunho: ou a pré-inscrição já mostra, ou é cadastro de obreiro já ativo (import).
  const apps = ((appRaw ?? []) as unknown as AppRaw[]).filter(a => a.status !== 'rascunho')

  // Recomendações (pastor e amigo) valem pras duas (a pré-inscrição pode já ter
  // candidatura em rascunho com link gerado); antecedentes e
  // hospedagem só pras candidaturas enviadas — igual a /inscricoes.
  const refAppIds = [
    ...interests.map(x => x.appRow?.id).filter((id): id is string => Boolean(id)),
    ...apps.map(a => a.id),
  ]
  const appIds = apps.map(a => a.id)
  const [{ data: refs }, { data: checks }, { data: hosp }, { data: advances }] = await Promise.all([
    refAppIds.length > 0
      ? db.from('reference_forms').select('staff_application_id, type, status, reviewed_at').in('type', ['pastor', 'amigo']).in('staff_application_id', refAppIds)
      : Promise.resolve({ data: [] }),
    appIds.length > 0
      ? db.from('background_checks').select('staff_application_id, status').in('staff_application_id', appIds)
      : Promise.resolve({ data: [] }),
    appIds.length > 0
      ? db.from('service_requests').select('staff_application_id, status, created_at')
        .eq('request_type', 'hospedagem_obreiro').in('staff_application_id', appIds)
        .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] }),
    appIds.length > 0
      ? db.from('pipeline_stage_advances').select('application_id, to_stage')
        .eq('application_type', 'obreiro').in('application_id', appIds)
      : Promise.resolve({ data: [] }),
  ])
  // Avanço manual de etapa feito pelo DH na tela da candidatura.
  const advanced = new Set(((advances ?? []) as Array<{ application_id: string; to_stage: string }>).map(a => `${a.application_id}|${a.to_stage}`))
  const adv = (id: string, stage: string) => advanced.has(`${id}|${stage}`)

  const refDoneIds = (type: 'pastor' | 'amigo') => new Set(
    ((refs ?? []) as Array<{ staff_application_id: string; type: string; status: string; reviewed_at: string | null }>)
      // Só conclui depois da conferência do DH.
      .filter(r => r.type === type && r.status === 'enviado' && !!r.reviewed_at).map(r => r.staff_application_id),
  )
  const pastorDoneIds = refDoneIds('pastor')
  const amigoDoneIds = refDoneIds('amigo')
  const bgByApp = new Map<string, { total: number; pendentes: number }>()
  for (const c of (checks ?? []) as Array<{ staff_application_id: string; status: string }>) {
    const s = bgByApp.get(c.staff_application_id) ?? { total: 0, pendentes: 0 }
    s.total += 1
    if (['pendente', 'solicitado', 'em_analise'].includes(c.status)) s.pendentes += 1
    bgByApp.set(c.staff_application_id, s)
  }
  const hospByApp = new Map<string, string>()
  for (const h of (hosp ?? []) as Array<{ staff_application_id: string; status: string }>) {
    if (!hospByApp.has(h.staff_application_id)) hospByApp.set(h.staff_application_id, h.status)
  }

  const href = (id: string) => `/${slug}/inscricoes?highlight=${id}&unidade=${unit.type === 'school' ? 'escola' : 'ministerio'}:${unit.id}`
  const out: UnitCandidate[] = []

  for (const { r, appRow } of interests) {
    out.push({
      id: r.id,
      name: r.full_name,
      kind: 'pre_inscricao',
      statusLabel: r.status === 'pendente' ? 'Aguardando contato' : r.status === 'em_contato' ? 'Em contato' : null,
      stages: obreiroStagesFrom({
        amigoRequired,
        formSubmitted: appRow ? hasFormData(appRow.form_data) : false,
        pastorDone: !!appRow && pastorDoneIds.has(appRow.id),
        amigoDone: !!appRow && amigoDoneIds.has(appRow.id),
        bgDone: false,
        hospedagemDone: false,
        approved: false,
      }),
      createdAt: r.created_at,
      daysOpen: daysAgo(r.created_at),
      directInvite: !!r.created_by,
      href: href(r.id),
    })
  }

  for (const a of apps) {
    const bg = bgByApp.get(a.id)
    out.push({
      id: a.id,
      name: a.people?.full_name ?? '—',
      kind: 'candidatura',
      statusLabel: null,
      stages: obreiroStagesFrom({
        amigoRequired,
        formSubmitted: true,
        pastorDone: pastorDoneIds.has(a.id) || !!a.pastor_reference_skip_reason || adv(a.id, 'Recomendação do pastor'),
        amigoDone: amigoDoneIds.has(a.id) || !!a.amigo_reference_skip_reason || adv(a.id, 'Recomendação do amigo'),
        bgDone: (!!bg && bg.total > 0 && bg.pendentes === 0) || adv(a.id, 'Verificação de antecedentes'),
        hospedagemDone: hospByApp.get(a.id) === 'resolvido' || !!a.hospedagem_skip_reason || adv(a.id, 'Hospedagem'),
        approved: false,
      }),
      createdAt: a.applied_at,
      daysOpen: daysAgo(a.applied_at),
      directInvite: false,
      href: href(a.id),
    })
  }

  return out.sort((x, y) => new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime())
}
