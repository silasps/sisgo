import Link from '@/components/ui/PrefetchLink'
import { createAdminClient } from '@/lib/supabase/admin'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'
import { acceptedApplicationIds, checkinModeFor } from '@/lib/events/tickets'
import type { FormConfig } from '@/lib/school/formConfig'
import { adicionarCredenciador, emitirIngressosConfirmados, removerCredenciador } from '../../../../checkin/actions'

type Props = {
  slug: string
  schoolId: string
  classId: string
  schoolConfig: FormConfig | null
  classConfig: FormConfig | null
  message?: string
  error?: string
}

// Turma de evento: ingressos com QR (emitidos ao aceitar a inscrição),
// leitor de check-in, credenciadores e lista de presença.
export async function CheckinSection({ slug, schoolId, classId, schoolConfig, classConfig, message, error }: Props) {
  const db = createAdminClient()
  const mode = checkinModeFor(schoolConfig, classConfig)
  const [acceptedIds, { data: tickets }, { count: checkinCount }, { data: staffRows }] = await Promise.all([
    acceptedApplicationIds(db, classId),
    db.from('event_tickets').select('application_id, revoked_at, emailed_at').eq('class_id', classId),
    db.from('event_checkins').select('id', { count: 'exact', head: true }).eq('class_id', classId),
    db.from('class_checkin_staff').select('id, user_id').eq('class_id', classId).order('created_at'),
  ])
  const valid = (tickets ?? []).filter(t => !t.revoked_at)
  const withTicket = new Set((tickets ?? []).map(t => t.application_id))
  const missing = acceptedIds.filter(id => !withTicket.has(id)).length
  const notEmailed = valid.filter(t => !t.emailed_at).length
  const staff = await Promise.all((staffRows ?? []).map(async s => {
    const { data } = await db.auth.admin.getUserById(s.user_id)
    const meta = (data.user?.user_metadata ?? {}) as { full_name?: string }
    return { id: s.id, name: meta.full_name ?? data.user?.email ?? 'Usuário', email: data.user?.email ?? '' }
  }))

  return (
    <section id="checkin" className="bg-white rounded-xl border border-gray-200 p-5 space-y-4 scroll-mt-4">
      <div>
        <h2 className="font-semibold text-gray-900">Ingressos e check-in</h2>
        <p className="text-xs text-gray-500 mt-1">
          Ao aceitar uma inscrição em Inscrições, cada pessoa (inclusive cada familiar) recebe por e-mail um ingresso com
          QR Code. Na chegada, a equipe lê o QR no leitor abaixo ou com a câmera do celular.{' '}
          {mode === 'diario' ? 'Modo: um check-in por dia.' : 'Modo: check-in só na chegada.'}{' '}
          <Link href={`/${slug}/escolas/${schoolId}/formulario-evento`} className="font-semibold text-brand-600 hover:text-brand-800">Mudar modo</Link>
        </p>
      </div>

      {message && <p className="text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">{message}</p>}
      {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

      <div className="grid grid-cols-2 gap-3 text-center">
        <div className="rounded-lg bg-gray-50 p-3"><p className="text-2xl font-bold text-gray-900">{valid.length}</p><p className="text-xs text-gray-500">ingressos válidos</p></div>
        <div className="rounded-lg bg-gray-50 p-3"><p className="text-2xl font-bold text-gray-900">{checkinCount ?? 0}</p><p className="text-xs text-gray-500">check-ins feitos</p></div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href={`/${slug}/checkin/${classId}`} className="inline-flex items-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">Abrir leitor de check-in</Link>
        <a href={`/${slug}/checkin/${classId}/presenca`} className="inline-flex items-center rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">Baixar lista de presença</a>
      </div>

      {(missing > 0 || notEmailed > 0) && (
        <form action={emitirIngressosConfirmados.bind(null, slug, classId)} className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
          <p className="text-xs text-amber-800">
            {missing > 0 && `${missing} inscrição(ões) aceita(s) ainda sem ingresso (aceitas antes desta função existir). `}
            {notEmailed > 0 && `${notEmailed} ingresso(s) ainda não foram por e-mail.`}
          </p>
          <SubmitButton pendingText="Enviando…" className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
            Emitir e enviar ingressos
          </SubmitButton>
        </form>
      )}

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-900">Credenciadores</h3>
        <p className="text-xs text-gray-500">
          Quem você marcar aqui pode ler os ingressos deste evento, mesmo sem ser da equipe da escola. A pessoa precisa ter
          login nesta base. A equipe e a liderança da escola já têm acesso.
        </p>
        {staff.length > 0 && (
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
            {staff.map(s => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{s.name}</p>
                  {s.email && s.email !== s.name && <p className="text-xs text-gray-500 truncate">{s.email}</p>}
                </div>
                <form action={removerCredenciador.bind(null, slug, classId)}>
                  <input type="hidden" name="staff_id" value={s.id} />
                  <ConfirmSubmitButton confirmMessage={`Tirar ${s.name} dos credenciadores deste evento?`} loadingLabel="Removendo…" className="text-xs font-medium text-red-600 hover:text-red-800">
                    Remover
                  </ConfirmSubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
        <form action={adicionarCredenciador.bind(null, slug, classId)} className="flex gap-2">
          <input name="email" type="email" required placeholder="E-mail de login da pessoa" className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
          <SubmitButton pendingText="Adicionando…" className="rounded-lg border border-brand-300 px-3 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50">
            Adicionar
          </SubmitButton>
        </form>
      </div>
    </section>
  )
}
