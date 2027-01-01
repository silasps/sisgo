import type { SupabaseClient } from '@supabase/supabase-js'
import { isCheckOpen } from '@/lib/background-checks/documents'
import { getRequiredDocuments } from '@/lib/org-documents/pending'
import { isFriendReferenceRequired } from '@/lib/staff/friendReference'
import { computeObreiroPendencias, isMinorByBirthDate, isReadmission, type ObreiroPendencia } from '@/lib/staff/obreiroPendencias'
import { choseRecentLeader } from '@/lib/staff/referenceContact'

// "De quem é a vez" em cada inscrição de obreiro já enviada. Parte da mesma
// regra da aprovação (computeObreiroPendencias): aqui só se separa o que o DH
// pode fazer agora, o que está com a hospitalidade e o que depende de outra
// pessoa. Usado em Inscrições, Pendentes e no Início do DH.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>

export type TurnAction = { text: string; href: string }
export type ApplicationTurn = {
  /** O que o DH precisa fazer agora. */
  dh: TurnAction[]
  /** Pedido de hospedagem esperando a resposta da hospitalidade. */
  hospitalidade: boolean
  /** Quem mais precisa agir ("o pastor responder"). */
  outros: string[]
}
export type ApplicationTurnRow = ApplicationTurn & { id: string; nome: string; unidade: string | null; since: string }

type CheckRow = { staff_application_id: string; check_type: string; status: string; flagged_concern: boolean; document_path: string | null }

export type TurnContext = {
  pastorStatus?: string | null
  amigoStatus?: string | null
  responsavelStatus?: string | null
  hospStatus?: string | null
  leaderChosen: boolean
  checks: CheckRow[]
  /** Etapas que o DH avançou à mão. */
  advanced: Set<string>
  talkRequested: boolean
}

/** Distribui as pendências de uma candidatura entre quem pode resolver cada uma. */
export function splitTurn(pendencias: ObreiroPendencia[], ctx: TurnContext, baseHref: string): ApplicationTurn {
  const turn: ApplicationTurn = { dh: [], hospitalidade: false, outros: [] }
  const dh = (text: string, section: string) => turn.dh.push({ text, href: `${baseHref}#${section}` })
  const who = ctx.leaderChosen ? 'líder' : 'pastor'
  for (const p of pendencias) {
    // O DH já decidiu seguir sem esta etapa.
    if (ctx.advanced.has(p.stage) && ['antecedentes', 'hospedagem'].includes(p.key)) continue
    switch (p.key) {
      case 'pastor':
        if (ctx.pastorStatus === 'enviado') dh(`Conferir a resposta do ${who}`, p.sectionId)
        else if (ctx.pastorStatus) turn.outros.push(`${who} responder`)
        else dh(`Pedir a recomendação do ${who}`, p.sectionId)
        break
      case 'amigo':
        if (ctx.amigoStatus === 'enviado') dh('Conferir a resposta do amigo', p.sectionId)
        else if (ctx.amigoStatus) turn.outros.push('amigo responder')
        else dh('Pedir a recomendação do amigo', p.sectionId)
        break
      case 'responsavel':
        if (ctx.responsavelStatus) turn.outros.push('responsável autorizar')
        else dh('Pedir a autorização do responsável', p.sectionId)
        break
      case 'antecedentes': {
        const open = ctx.checks.filter(isCheckOpen).length
        const concern = ctx.checks.some(c => c.status === 'reprovado' || c.flagged_concern)
        dh(concern ? 'Avaliar os antecedentes' : open > 0 ? `Verificar antecedentes (falta${open > 1 ? 'm' : ''} ${open})` : 'Verificar antecedentes', p.sectionId)
        break
      }
      case 'documentos':
        if (ctx.talkRequested) dh('Conversar sobre um documento', p.sectionId)
        else turn.outros.push('pessoa assinar os documentos')
        break
      case 'hospedagem':
        if (ctx.hospStatus === 'pendente' || ctx.hospStatus === 'em_analise') turn.hospitalidade = true
        else dh(ctx.hospStatus ? 'Rever a hospedagem' : 'Pedir a hospedagem', p.sectionId)
        break
      case 'lideranca':
        turn.outros.push('liderança validar o retorno')
        break
      case 'formulario':
        turn.outros.push('pessoa enviar o formulário')
        break
    }
  }
  if (turn.dh.length === 0 && !turn.hospitalidade && turn.outros.length === 0) {
    turn.dh.push({ text: 'Dar a decisão final', href: baseHref })
  }
  return turn
}

const rowsOf = <T,>(res: { data: unknown; error: { message: string } | null }): T[] => {
  if (res.error) throw new Error(res.error.message)
  return (res.data ?? []) as T[]
}

/** Inscrições de obreiro enviadas e ainda sem decisão, com a vez de cada uma (mais antigas primeiro). */
export async function getApplicationTurns(db: Db, orgId: string, slug: string): Promise<ApplicationTurnRow[]> {
  type App = {
    id: string; person_id: string | null; applied_at: string; form_data: Record<string, unknown> | null
    pastor_reference_skip_reason: string | null; amigo_reference_skip_reason: string | null
    hospedagem_skip_reason: string | null; leader_accepted_at: string | null
    people: { full_name: string } | null; ministries: { name: string } | null; schools: { name: string } | null
  }
  const apps = rowsOf<App>(await db.from('staff_applications')
    .select('id, person_id, applied_at, form_data, pastor_reference_skip_reason, amigo_reference_skip_reason, hospedagem_skip_reason, leader_accepted_at, people(full_name), ministries(name), schools(name)')
    .eq('organization_id', orgId).in('status', ['enviado', 'pendente', 'em_analise'])
    .order('applied_at', { ascending: true }))
  if (apps.length === 0) return []
  const ids = apps.map(a => a.id)

  const [amigoRequired, refsRes, checksRes, hospRes, advRes, documents] = await Promise.all([
    isFriendReferenceRequired(db, orgId),
    db.from('reference_forms').select('staff_application_id, type, status, reviewed_at')
      .in('staff_application_id', ids).in('type', ['pastor', 'amigo', 'responsavel']),
    db.from('background_checks').select('staff_application_id, check_type, status, flagged_concern, document_path').in('staff_application_id', ids),
    db.from('service_requests').select('staff_application_id, status').eq('request_type', 'hospedagem_obreiro')
      .in('staff_application_id', ids).order('created_at', { ascending: false }),
    db.from('pipeline_stage_advances').select('application_id, to_stage').eq('application_type', 'obreiro').in('application_id', ids),
    Promise.all(apps.map(a => getRequiredDocuments(db, {
      organizationId: orgId, audiences: ['obreiro'], personIds: [a.person_id], staffApplicationId: a.id,
    }))),
  ])
  const refs = rowsOf<{ staff_application_id: string; type: string; status: string; reviewed_at: string | null }>(refsRes)
  const checks = rowsOf<CheckRow>(checksRes)
  const hosp = rowsOf<{ staff_application_id: string; status: string }>(hospRes)
  const advances = rowsOf<{ application_id: string; to_stage: string }>(advRes)

  return apps.map((a, i) => {
    const ref = (type: string) => refs.find(r => r.staff_application_id === a.id && r.type === type)
    const [pastor, amigo, responsavel] = [ref('pastor'), ref('amigo'), ref('responsavel')]
    const appChecks = checks.filter(c => c.staff_application_id === a.id)
    const hospStatus = hosp.find(h => h.staff_application_id === a.id)?.status
    const s2 = (a.form_data as Record<string, Record<string, string>> | null)?.s2
    const pendencias = computeObreiroPendencias({
      formSubmitted: true,
      pastorStatus: pastor?.status, pastorReviewed: !!pastor?.reviewed_at, pastorSkipped: !!a.pastor_reference_skip_reason,
      amigoRequired,
      amigoStatus: amigo?.status, amigoReviewed: !!amigo?.reviewed_at, amigoSkipped: !!a.amigo_reference_skip_reason,
      isMinor: isMinorByBirthDate(s2?.data_nascimento), responsavelStatus: responsavel?.status,
      checks: appChecks, documents: documents[i],
      hospStatus, hospSkipped: !!a.hospedagem_skip_reason,
      leaderValidationMissing: isReadmission(a.form_data) && !a.leader_accepted_at,
    })
    return {
      id: a.id, nome: a.people?.full_name ?? '—', unidade: a.ministries?.name ?? a.schools?.name ?? null, since: a.applied_at,
      ...splitTurn(pendencias, {
        pastorStatus: pastor?.status, amigoStatus: amigo?.status, responsavelStatus: responsavel?.status, hospStatus,
        leaderChosen: choseRecentLeader(a.form_data), checks: appChecks,
        advanced: new Set(advances.filter(x => x.application_id === a.id).map(x => x.to_stage)),
        talkRequested: documents[i].some(d => d.status === 'conversa'),
      }, `/${slug}/inscricoes/formulario-obreiro/${a.id}`),
    }
  })
}

/** Para quem não é da gestão: só de quem é a vez, sem os detalhes do DH. */
export function turnForLeaders(turn: ApplicationTurn): ApplicationTurn {
  return { dh: [], hospitalidade: turn.hospitalidade, outros: [...(turn.dh.length > 0 ? ['DH dar andamento'] : []), ...turn.outros] }
}
