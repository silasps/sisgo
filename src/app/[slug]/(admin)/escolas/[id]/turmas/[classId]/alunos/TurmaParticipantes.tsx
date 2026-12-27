import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { GraduationCap, Award } from 'lucide-react'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { HEALTH_ROLES } from '@/lib/auth/permissions'
import { participantNoun } from '@/lib/schools'
import { atualizarSituacaoParticipante } from '../../actions'
import { SubmitButton } from '@/components/ui/SubmitButton'


const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  ativo:      { label: 'Ativo',      color: 'bg-green-50 text-green-700' },
  trancado:   { label: 'Trancado',   color: 'bg-yellow-50 text-yellow-700' },
  concluido:  { label: 'Concluído',  color: 'bg-blue-50 text-blue-700' },
  reprovado:  { label: 'Reprovado',  color: 'bg-red-50 text-red-700' },
}

// Participantes de uma turma — ou de uma edição de evento, quando aberta
// pela área do evento (/eventos/[classId]/participantes).
export async function TurmaParticipantes({ slug, id, classId }: { slug: string; id: string; classId: string }) {

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: org } = await supabase.from('organizations').select('id').eq('slug', slug).single()
  if (!org) notFound()

  const { role } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const canSeeHealth = HEALTH_ROLES.includes(role as never)

  const db = createAdminClient()

  const { data: escola } = await db.from('schools').select('name, school_type').eq('id', id).single()
  const { data: turma } = await db.from('school_classes').select('id, name, starts_at, ends_at').eq('id', classId).single()
  if (!escola || !turma) notFound()
  const noun = participantNoun(escola.school_type)
  const nounLower = participantNoun(escola.school_type, { lowercase: true })
  const nounPluralLower = participantNoun(escola.school_type, { plural: true, lowercase: true })

  type StudentRow = {
    id: string
    status: string
    enrolled_at: string
    person_id: string
    people: { id: string; full_name: string } | null
  }

  const { data: students } = await db
    .from('class_students')
    .select('id, status, enrolled_at, person_id, people(id, full_name)')
    .eq('class_id', classId)
    .order('enrolled_at', { ascending: true })

  const rows = (students ?? []) as unknown as StudentRow[]
  const total = rows.length
  const ativos = rows.filter(r => r.status === 'ativo').length
  const concluidos = rows.filter(r => r.status === 'concluido').length

  // Participante = quem já foi aprovado. Quem ainda está em análise ou na
  // lista de espera aparece aqui só como contagem, com o caminho para a
  // lista de inscrições já filtrada nesta turma — a tela nunca fica
  // "zerada" sem dizer por quê.
  const { data: appRows } = await db.from('school_applications')
    .select('status, group_role, lista:form_data->ev->lista_espera, school_interest_forms(status)')
    .eq('class_id', classId).in('status', ['enviado', 'em_analise'])
  const pendingApps = ((appRows ?? []) as unknown as { status: string; group_role: string | null; lista: unknown; school_interest_forms: { status: string } | null }[])
    .filter(a => !['descartado', 'excluido', 'convertido'].includes(a.school_interest_forms?.status ?? ''))
  const waitlisted = pendingApps.filter(a => !!a.lista).length
  const inReview = pendingApps.length - waitlisted
  const isEvent = escola.school_type === 'evento'
  const inscricoesHref = isEvent ? `/${slug}/eventos/${classId}` : `/${slug}/inscricoes?turma=${classId}`

  return (
    <>
      <main className="p-4 md:p-6 space-y-4">

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm">
          <p className="text-gray-600">
            Aqui ficam os {nounPluralLower} <strong className="text-gray-900">aprovados</strong>.
            {inReview > 0 && <> <strong className="text-blue-700">{inReview}</strong> {inReview === 1 ? 'inscrição está' : 'inscrições estão'} em análise.</>}
            {waitlisted > 0 && <> <strong className="text-amber-700">{waitlisted}</strong> na lista de espera.</>}
          </p>
          <Link href={inscricoesHref} className="shrink-0 text-xs font-semibold text-brand-600 hover:text-brand-800">
            {isEvent ? 'Abrir painel de inscrições →' : 'Ver inscrições desta turma →'}
          </Link>
        </div>

        <div className="grid grid-cols-3 gap-3 animate-stagger">
          {[
            { label: 'Total', value: total, color: 'text-gray-700' },
            { label: 'Ativos', value: ativos, color: 'text-green-700' },
            { label: 'Concluídos', value: concluidos, color: 'text-blue-700' },
          ].map(s => (
            <div key={s.label} className="bg-white rounded-xl border border-gray-200 p-4 text-center">
              <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
              <p className="text-xs text-gray-400 mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>

        {!rows.length ? (
          <div className="bg-white rounded-xl border border-dashed border-gray-300 p-10 text-center">
            <GraduationCap size={32} className="text-gray-200 mx-auto mb-3" />
            <p className="text-gray-500 text-sm">Nenhum {nounLower} aprovado nesta turma ainda.</p>
            <p className="text-xs text-gray-400 mt-1">
              {inReview + waitlisted > 0
                ? <>Há {inReview + waitlisted} {inReview + waitlisted === 1 ? 'inscrição aguardando' : 'inscrições aguardando'}: ao aprovar, a pessoa aparece aqui. <Link href={inscricoesHref} className="font-semibold text-brand-600 hover:text-brand-800">Ver inscrições</Link></>
                : <>Ao aprovar uma inscrição, a pessoa aparece aqui.</>}
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">{noun}</th>
                  <th className="hidden sm:table-cell text-left px-4 py-3 font-medium text-gray-600">Matriculado em</th>
                  <th className="text-left px-4 py-3 font-medium text-gray-600">Status</th>
                  <th className="text-right px-4 py-3 font-medium text-gray-600">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map(r => {
                  const pessoa = r.people as { id: string; full_name: string } | null
                  const statusInfo = STATUS_LABEL[r.status] ?? { label: r.status, color: 'bg-gray-100 text-gray-500' }
                  const initials = (pessoa?.full_name ?? '?').split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase()
                  return (
                    <tr key={r.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 text-xs font-bold flex items-center justify-center shrink-0">
                            {initials}
                          </span>
                          <span className="font-medium text-gray-900">{pessoa?.full_name ?? '—'}</span>
                        </div>
                      </td>
                      <td className="hidden sm:table-cell px-4 py-3 text-xs text-gray-400">
                        {new Date(r.enrolled_at).toLocaleDateString('pt-BR')}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${statusInfo.color}`}>
                          {statusInfo.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          {r.status === 'ativo' && (
                            <form action={atualizarSituacaoParticipante}>
                              <input type="hidden" name="class_student_id" value={r.id} />
                              <input type="hidden" name="status" value="concluido" />
                              <input type="hidden" name="slug" value={slug} />
                              <input type="hidden" name="school_id" value={id} />
                              <input type="hidden" name="class_id" value={classId} />
                              <SubmitButton
                                className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg transition-colors font-medium"
                              >
                                Concluído
                              </SubmitButton>
                            </form>
                          )}
                          {r.status === 'concluido' && pessoa?.id && (
                            <Link
                              href={`/${slug}/escolas/${id}/turmas/${classId}/certificado/${pessoa.id}`}
                              className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded-lg transition-colors font-medium"
                            >
                              <Award size={12} />
                              Certificado
                            </Link>
                          )}
                          {pessoa?.id && canSeeHealth && (
                            <Link
                              href={`/${slug}/pessoas/${pessoa.id}/saude`}
                              className="text-xs text-gray-400 hover:text-brand-600 transition-colors"
                            >
                              Saúde
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </>
  )
}
