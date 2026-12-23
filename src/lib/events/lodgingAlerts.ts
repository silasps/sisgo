import type { createAdminClient } from '@/lib/supabase/admin'
import { getHospitalityUserIds } from '@/lib/reservations'
import { sendPushToUsers } from '@/lib/notifications/push'

type Db = ReturnType<typeof createAdminClient>

// Hospedagem que muda DEPOIS do envio (ex.: quem tinha inscrição própria com
// hospedagem foi vinculado à família e passa a ficar no quarto dela): a
// hospitalidade precisa saber para ajustar quarto/cama. Vai para as
// Pendências dela (service_requests, mesmo contador do menu, com "Resolvido")
// e por push para quem cuida da hospedagem na base.

export const LODGING_CHANGE_REQUEST = 'mudanca_hospedagem'

const CATEGORY_LABEL: Record<string, string> = {
  masculina: 'quarto masculino',
  feminina: 'quarto feminino',
  casal: 'quarto de casal',
  familia: 'quarto de família',
}

export function lodgingCategoryLabel(categoria: string | null | undefined): string | null {
  return categoria ? CATEGORY_LABEL[categoria] ?? categoria : null
}

function isoDate(value: string | null | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null
}

export function formatStay(chegada: string | null | undefined, saida: string | null | undefined): string | null {
  const br = (d: string) => d.slice(0, 10).split('-').reverse().join('/')
  const a = isoDate(chegada)
  const b = isoDate(saida)
  if (a && b) return `${br(a)} a ${br(b)}`
  if (a) return `chegada em ${br(a)}`
  return null
}

/** Cria o aviso nas Pendências da hospitalidade e manda push. Nunca derruba quem chamou. */
export async function alertHospitalityLodgingChange(db: Db, params: {
  organizationId: string
  applicationId: string
  subject: string
  description: string
  arrivalDate?: string | null
  departureDate?: string | null
}): Promise<void> {
  try {
    const { error } = await db.from('service_requests').insert({
      organization_id: params.organizationId,
      // Vem do formulário público (sem login) ou de uma ação da equipe.
      requester_id: null,
      requester_role: 'Formulário do evento',
      target_department: 'hospitalidade',
      request_type: LODGING_CHANGE_REQUEST,
      subject: params.subject,
      description: params.description,
      school_application_id: params.applicationId,
      requested_arrival_date: isoDate(params.arrivalDate),
      requested_departure_date: isoDate(params.departureDate),
    })
    if (error) {
      console.error('[lodgingAlerts] aviso não criado:', error.message)
      return
    }
    const [{ data: org }, recipients] = await Promise.all([
      db.from('organizations').select('slug').eq('id', params.organizationId).maybeSingle(),
      getHospitalityUserIds(db, params.organizationId),
    ])
    if (org?.slug) {
      await sendPushToUsers(recipients, {
        title: 'Mudança de hospedagem',
        body: params.subject,
        data: { url: `/${org.slug}/pendentes` },
      })
    }
  } catch (err) {
    console.error('[lodgingAlerts] falha ao avisar a hospitalidade:', err instanceof Error ? err.message : err)
  }
}

/** Fecha o aviso ainda aberto desta inscrição (ex.: vínculo desfeito antes de a hospitalidade agir). Devolve se havia um. */
export async function closeOpenLodgingChangeAlert(db: Db, applicationId: string, note: string): Promise<boolean> {
  const { data } = await db.from('service_requests')
    .update({ status: 'resolvido', resolution_notes: note, reviewed_at: new Date().toISOString() })
    .eq('school_application_id', applicationId)
    .eq('request_type', LODGING_CHANGE_REQUEST)
    .in('status', ['pendente', 'em_analise'])
    .select('id')
  return !!data?.length
}
