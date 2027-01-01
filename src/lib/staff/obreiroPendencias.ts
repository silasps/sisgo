import type { SupabaseClient } from '@supabase/supabase-js'
import { isFriendReferenceRequired } from '@/lib/staff/friendReference'
import { getRequiredDocuments } from '@/lib/org-documents/pending'
import { isCheckOpen, type CheckLike } from '@/lib/background-checks/documents'

// O que ainda está em aberto numa candidatura de obreiro na hora de aprovar.
// Aprovar com pendência é permitido, mas exige justificativa por pendência —
// fica registrado (pipeline_stage_advances, from_stage 'Aprovado') quem
// aprovou sem respeitar a etapa e por quê. Mesma regra na tela (alerta +
// modal) e no servidor (finalizarObreiroCore recusa sem as justificativas).
//
// "Pulei a etapa" formal (pastor_/amigo_reference_skip_reason, hospedagem_skip_reason)
// resolve a pendência, e o avanço manual de uma recomendação SEM resposta grava
// esse mesmo pulo. Nas demais etapas, avanço manual NÃO resolve: só destrava a barra,
// a verificação/resposta continua faltando de fato. A justificativa do avanço
// manual vem pré-preenchida no modal.

export type ObreiroPendencia = {
  key: 'formulario' | 'lideranca' | 'pastor' | 'amigo' | 'responsavel' | 'antecedentes' | 'documentos' | 'hospedagem'
  /** Rótulo da etapa — vai como to_stage no registro. */
  stage: string
  /** id da seção na tela da candidatura (menu de seções / rolagem). */
  sectionId: string
  title: string
  detail: string
}

export function isMinorByBirthDate(dateStr: string | null | undefined) {
  if (!dateStr) return false
  const then = new Date(dateStr + 'T00:00:00')
  if (Number.isNaN(then.getTime())) return false
  const now = new Date()
  let years = now.getFullYear() - then.getFullYear()
  if (now.getMonth() < then.getMonth() || (now.getMonth() === then.getMonth() && now.getDate() < then.getDate())) years -= 1
  return years >= 0 && years < 18
}

export function computeObreiroPendencias(input: {
  /** A pessoa concluiu e enviou o formulário (não é mais rascunho). */
  formSubmitted: boolean
  pastorStatus: string | null | undefined
  pastorReviewed: boolean
  pastorSkipped: boolean
  /** A instituição pede recomendação de amigo (Configurações)? */
  amigoRequired: boolean
  amigoStatus: string | null | undefined
  amigoReviewed: boolean
  amigoSkipped: boolean
  isMinor: boolean
  responsavelStatus: string | null | undefined
  checks: CheckLike[]
  /** Documentos da instituição que pedem assinatura. */
  documents: { title: string; status: string }[]
  hospStatus: string | null | undefined
  hospSkipped: boolean
  /** Readmissão sem a validação do líder do ministério/escola de destino. */
  leaderValidationMissing?: boolean
}): ObreiroPendencia[] {
  const out: ObreiroPendencia[] = []
  if (!input.formSubmitted) {
    out.push({
      key: 'formulario', stage: 'Formulário enviado', sectionId: 'formulario-incompleto',
      title: 'Formulário da pessoa', detail: 'ainda não foi concluído',
    })
  }
  if (input.leaderValidationMissing) {
    out.push({
      key: 'lideranca', stage: 'Validação da liderança', sectionId: 'readmissao',
      title: 'Validação da liderança', detail: 'readmissão ainda não validada pela liderança',
    })
  }
  // Recomendação só está resolvida quando respondida E conferida pelo DH.
  if (!(input.pastorStatus === 'enviado' && input.pastorReviewed) && !input.pastorSkipped) {
    out.push({
      key: 'pastor', stage: 'Recomendação do pastor', sectionId: 'referencias',
      title: 'Recomendação do pastor ou líder',
      detail: input.pastorStatus === 'enviado' ? 'respondida, falta a conferência do DH' : input.pastorStatus ? 'quem foi indicado ainda não respondeu' : 'não foi solicitada',
    })
  }
  if (input.amigoRequired && !(input.amigoStatus === 'enviado' && input.amigoReviewed) && !input.amigoSkipped) {
    out.push({
      key: 'amigo', stage: 'Recomendação do amigo', sectionId: 'referencias',
      title: 'Recomendação do amigo',
      detail: input.amigoStatus === 'enviado' ? 'respondida, falta a conferência do DH' : input.amigoStatus ? 'o amigo ainda não respondeu' : 'não foi solicitada',
    })
  }
  if (input.isMinor && input.responsavelStatus !== 'enviado') {
    out.push({
      key: 'responsavel', stage: 'Autorização do responsável', sectionId: 'referencias',
      title: 'Autorização do responsável', detail: 'candidato menor de idade sem autorização do responsável',
    })
  }
  const concern = input.checks.some(c => c.status === 'reprovado' || c.flagged_concern)
  // Certidão "aprovada" sem o arquivo anexado também conta como pendente.
  const pending = input.checks.filter(isCheckOpen).length
  if (concern || pending > 0 || input.checks.length === 0) {
    out.push({
      key: 'antecedentes', stage: 'Verificação de antecedentes', sectionId: 'antecedentes',
      title: 'Verificação de antecedentes',
      detail: concern ? 'reprovada ou marcada como preocupante'
        : input.checks.length === 0 ? 'nenhuma verificação registrada'
        : `${pending} de ${input.checks.length} ainda pendente${pending > 1 ? 's' : ''}`,
    })
  }
  const unsigned = input.documents.filter(d => d.status !== 'assinado')
  if (unsigned.length > 0) {
    const talk = unsigned.some(d => d.status === 'conversa')
    out.push({
      key: 'documentos', stage: 'Documentos e assinaturas', sectionId: 'documentos-assinaturas',
      title: 'Documentos e assinaturas',
      detail: `${talk ? 'pediu para conversar com o DH; ' : ''}falta assinar: ${unsigned.map(d => d.title).join(', ')}`,
    })
  }
  if (input.hospStatus !== 'resolvido' && !input.hospSkipped) {
    out.push({
      key: 'hospedagem', stage: 'Hospedagem', sectionId: 'hospitalidade',
      title: 'Hospitalidade',
      detail: input.hospStatus ? 'a hospitalidade ainda não respondeu' : 'hospedagem não foi solicitada',
    })
  }
  return out
}

/** Versão que busca tudo no banco — usada pelo servidor na aprovação. */
export async function loadObreiroPendencias(db: SupabaseClient, applicationId: string): Promise<ObreiroPendencia[]> {
  const [{ data: app }, { data: refs }, { data: checks }, { data: hosp }] = await Promise.all([
    db.from('staff_applications').select('status, organization_id, pastor_reference_skip_reason, amigo_reference_skip_reason, hospedagem_skip_reason, form_data, leader_accepted_at, person_id').eq('id', applicationId).maybeSingle(),
    db.from('reference_forms').select('type, status, reviewed_at').eq('staff_application_id', applicationId).in('type', ['pastor', 'amigo', 'responsavel']),
    db.from('background_checks').select('check_type, status, flagged_concern, document_path').eq('staff_application_id', applicationId),
    db.from('service_requests').select('status').eq('staff_application_id', applicationId).eq('request_type', 'hospedagem_obreiro')
      .order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ])
  const [amigoRequired, documents] = await Promise.all([
    app ? isFriendReferenceRequired(db, app.organization_id) : true,
    app ? getRequiredDocuments(db, {
      organizationId: app.organization_id, audiences: ['obreiro'], personIds: [app.person_id], staffApplicationId: applicationId,
    }) : [],
  ])
  const refRows = (refs ?? []) as { type: string; status: string; reviewed_at: string | null }[]
  const s2 = (app?.form_data as Record<string, Record<string, string>> | null)?.s2
  return computeObreiroPendencias({
    formSubmitted: app?.status !== 'rascunho',
    pastorStatus: refRows.find(r => r.type === 'pastor')?.status,
    pastorReviewed: !!refRows.find(r => r.type === 'pastor')?.reviewed_at,
    pastorSkipped: !!app?.pastor_reference_skip_reason,
    amigoRequired,
    amigoStatus: refRows.find(r => r.type === 'amigo')?.status,
    amigoReviewed: !!refRows.find(r => r.type === 'amigo')?.reviewed_at,
    amigoSkipped: !!app?.amigo_reference_skip_reason,
    isMinor: isMinorByBirthDate(s2?.data_nascimento),
    responsavelStatus: refRows.find(r => r.type === 'responsavel')?.status,
    checks: (checks ?? []) as CheckLike[],
    documents,
    hospStatus: hosp?.status,
    hospSkipped: !!app?.hospedagem_skip_reason,
    leaderValidationMissing: isReadmission(app?.form_data) && !app?.leader_accepted_at,
  })
}

export type ReadmissionPrefill = { from_application_id?: string; approved_at?: string | null; documentos?: string[] }

/** Formulário de readmissão (dados recuperados do último cadastro, ver staffApplicationInvite). */
export function getReadmission(formData: unknown): ReadmissionPrefill | null {
  const prefill = (formData as { prefill?: { readmissao?: ReadmissionPrefill } } | null)?.prefill
  return prefill?.readmissao ?? null
}
export function isReadmission(formData: unknown) {
  return !!getReadmission(formData)
}
