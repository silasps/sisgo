import { createAdminClient } from '@/lib/supabase/admin'
import { sendPushToUsers } from './push'
import { getRecipientUserIds } from './recipients'

type NotificationEvent = {
  id: string
  event_type: string
  payload: {
    table_name: string
    operation: string
    record_id: string
    organization_id: string
    school_id?: string
    ministry_id?: string
    person_name?: string
    /** Login do obreiro (desligamento: aviso de "preencha o formulário"). */
    person_user_id?: string | null
    /** Pedido de saída: definitivo, desligamento_temporario ou afastamento (migration 176). */
    kind?: string
    /** Afastamento/desligamento temporário (staff_leaves): fim do período. */
    ends_on?: string
    /** cross_org_history: nomes das outras instituições por onde a pessoa passou. */
    places?: string
    /** annual_report: unidade, ano do balanço, prazo (dd/mm) e se é lembrete. */
    unit_name?: string
    year?: number
    deadline?: string
    reminder?: boolean
    old_status?: string
    new_status?: string
  }
}

function kindWord(kind?: string): string {
  return kind === 'afastamento' ? 'afastamento' : kind === 'desligamento_temporario' ? 'desligamento temporário' : 'desligamento'
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const EVENT_LABELS: Record<string, { title: string; titleFn?: (p: NotificationEvent['payload']) => string; bodyFn: (p: NotificationEvent['payload']) => string }> = {
  staff_termination_request: {
    title: 'Desligamento',
    titleFn: (p) => {
      const w = kindWord(p.kind)
      return p.new_status === 'aguardando_formulario' ? `Formulário de ${w}`
        : p.new_status === 'aguardando_dh' ? `${cap(w)} aguardando o DH` : `Pedido de ${w}`
    },
    bodyFn: (p) => {
      const w = kindWord(p.kind)
      return p.new_status === 'aguardando_formulario'
        ? `Sua liderança iniciou o seu ${w} — preencha o formulário em Minha conta`
        : p.new_status === 'aguardando_dh'
        ? `${p.person_name ?? 'Obreiro'}: formulário e OK do líder prontos — conclua em Processos`
        : `${p.person_name ?? 'Um obreiro'} pediu ${w} — converse e dê o OK no Quadro de Obreiros`
    },
  },
  // DH iniciou o desligamento e mandou o link do formulário à pessoa
  // (iniciarDesligamentoDH): o líder da unidade só fica sabendo.
  staff_termination_info: {
    title: 'Desligamento iniciado pelo DH',
    titleFn: (p) => `${cap(kindWord(p.kind))} iniciado pelo DH`,
    bodyFn: (p) => `${p.person_name ?? 'Um obreiro'} vai preencher o formulário pelo link e o DH conclui — você não precisa fazer nada`,
  },
  // Afastamento com prazo vencido (cron, lib/staff/leaveCron): pendência do DH.
  staff_leave_expired: {
    title: 'Afastamento com prazo vencido',
    bodyFn: (p) => `${p.person_name ?? 'Um obreiro'}: o afastamento terminou — registre o retorno, prorrogue ou desligue em Processos`,
  },
  cross_org_history: {
    title: 'Passagem por outras instituições',
    bodyFn: (p) => `${p.person_name ?? 'Um candidato'} já passou por ${p.places ?? 'outra instituição do SISGO'} — veja os contatos na inscrição`,
  },
  // Aluno da ETED pediu para servir como obreiro: o líder da escola dá o
  // parecer (lib/students/staffRequestActions). Só os líderes da escola.
  student_staff_request: {
    title: 'Aluno quer servir como obreiro',
    bodyFn: (p) => `${p.person_name ?? 'Um aluno'} pediu para servir na base — dê o seu parecer na página da escola`,
  },
  // Balanço de fim de ano (lib/annual-report): abertura e lembretes, só para
  // os líderes da unidade.
  annual_report: {
    title: 'Balanço de fim de ano',
    titleFn: (p) => p.reminder ? `Balanço ${p.year ?? ''} pendente`.trim() : `Balanço ${p.year ?? ''}`.trim(),
    bodyFn: (p) => p.reminder
      ? `O balanço ${p.unit_name ? `de ${p.unit_name} ` : ''}ainda não foi confirmado${p.deadline ? ` — prazo ${p.deadline}` : ''}`
      : `A base abriu o balanço do ano${p.deadline ? ` (prazo ${p.deadline})` : ''} — preencha o ${p.unit_name ? `de ${p.unit_name}` : 'da sua unidade'} na aba Balanço`,
  },
  staff_exit_interview_flagged: {
    title: 'Entrevista de saída pede atenção',
    bodyFn: (p) => `${p.person_name ?? 'Um ex-obreiro'} deixou um retorno que a liderança precisa ver`,
  },
  interest_form: {
    title: 'Nova pré-inscrição',
    bodyFn: (p) => p.person_name
      ? `${p.person_name} se pré-inscreveu`
      : 'Uma nova pré-inscrição foi recebida',
  },
  student_application: {
    title: 'Inscrição de aluno',
    bodyFn: (p) => p.operation === 'INSERT'
      ? 'Nova inscrição de aluno recebida'
      : `Status alterado para: ${statusLabel(p.new_status)}`,
  },
  staff_interest_form: {
    title: 'Nova pré-inscrição de obreiro',
    bodyFn: (p) => p.person_name
      ? `${p.person_name} quer servir — veja em Inscrições`
      : 'Alguém se inscreveu para servir — veja em Inscrições',
  },
  staff_application: {
    title: 'Inscrição de obreiro',
    bodyFn: (p) => p.operation === 'INSERT'
      ? 'Nova inscrição de obreiro recebida'
      : `Status alterado para: ${statusLabel(p.new_status)}`,
  },
  ministry_request: {
    title: 'Solicitação de ministério',
    bodyFn: (p) => p.operation === 'INSERT'
      ? 'Nova solicitação de ministério'
      : `Solicitação ${statusLabel(p.new_status)}`,
  },
  background_check_concern: {
    title: 'Alerta de antecedentes',
    bodyFn: (p) => p.new_status === 'reprovado'
      ? 'Verificação de antecedentes reprovada — requer atenção do DH'
      : 'Verificação de antecedentes sinalizada como preocupante — requer atenção do DH',
  },
  service_request: {
    title: 'Solicitação de serviço',
    bodyFn: (p) => p.operation === 'INSERT'
      ? 'Nova solicitação de serviço'
      : `Solicitação ${statusLabel(p.new_status)}`,
  },
  staff_assigned: {
    title: 'Novo obreiro atribuído à base',
    bodyFn: (p) => p.person_name
      ? `${p.person_name} foi atribuído(a) à sua base pelo super admin — defina a área e função no Quadro de Obreiros`
      : 'Um usuário foi atribuído à sua base pelo super admin — defina a área e função no Quadro de Obreiros',
  },
}

function statusLabel(status?: string | null): string {
  const map: Record<string, string> = {
    pendente: 'pendente',
    em_analise: 'em análise',
    em_contato: 'em contato',
    aprovado: 'aprovado',
    aprovada: 'aprovada',
    reprovado: 'reprovado',
    convertido: 'convertido',
    descartado: 'descartado',
    rejeitado: 'rejeitado',
    rejeitada: 'rejeitada',
    cancelado: 'cancelado',
    resolvido: 'resolvido',
    enviado: 'enviado',
    formulario_enviado: 'formulário enviado',
  }
  return status ? (map[status] ?? status) : 'desconhecido'
}

export async function processNotificationEvents() {
  const supabase = createAdminClient()

  const { data: events } = await supabase
    .from('notification_events')
    .select('*')
    .is('processed_at', null)
    .order('created_at', { ascending: true })
    .limit(50)

  if (!events || events.length === 0) return { processed: 0 }

  let processed = 0

  for (const event of events as NotificationEvent[]) {
    const label = EVENT_LABELS[event.event_type]
    if (!label) continue

    const payload = event.payload
    // Desligamento: cada etapa avisa quem age nela — formulário pendente só
    // o obreiro; aguardando DH só a gestão; pedido novo gestão + líder da
    // unidade. Entrevista de saída com alerta: só a gestão (nunca o líder
    // direto — getRecipientUserIds sem unidade já faz isso).
    const isTermination = event.event_type === 'staff_termination_request'
    const recipients = isTermination && payload.new_status === 'aguardando_formulario'
      ? (payload.person_user_id ? [payload.person_user_id] : [])
      : isTermination && payload.new_status === 'aguardando_dh'
      ? await getRecipientUserIds(event.event_type, payload.organization_id)
      : await getRecipientUserIds(
        event.event_type,
        payload.organization_id,
        payload.school_id,
        payload.ministry_id,
      )

    if (recipients.length > 0) {
      await sendPushToUsers(recipients, {
        title: label.titleFn?.(payload) ?? label.title,
        body: label.bodyFn(payload),
        data: {
          event_type: event.event_type,
          organization_id: payload.organization_id,
          record_id: payload.record_id,
        },
      })

      // Log sent notifications
      const logs = recipients.map(userId => ({
        event_id: event.id,
        user_id: userId,
        channel: 'push' as const,
        status: 'sent',
        sent_at: new Date().toISOString(),
      }))
      await supabase.from('notification_logs').insert(logs)
    }

    await supabase
      .from('notification_events')
      .update({ processed_at: new Date().toISOString() })
      .eq('id', event.id)

    processed++
  }

  return { processed }
}
