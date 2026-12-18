import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { notFound, redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { getTerminationRequestById } from '@/lib/staff/termination'
import { lookupPersonPhone } from '@/lib/staff/accountCredentials'
import { EXIT_RATINGS, CONCORDA_LABEL, VOLTARIA_LABEL, type ExitAnswers } from '@/lib/staff/exitInterview'
import { TerminationSummary } from '@/components/staff/termination/TerminationSummary'
import { ExitInterviewLinkBox } from '@/components/staff/termination/ExitInterviewLinkBox'
import { getIdentityOptions } from '@/lib/staff/terminationLink'
import { MAX_VERIFY_ATTEMPTS } from '@/lib/staff/terminationPolicy'
import { PrintControls } from '../../../../escolas/[id]/turmas/[classId]/certificado/[personId]/PrintControls'
import { TERMINATION_REASON_LABELS, AGREES_LABEL } from '@/lib/staff/terminationPolicy'
import { declarationText } from '@/lib/staff/leavePolicy'

type Props = { params: Promise<{ slug: string; personId: string; terminationId: string }> }

function formatDateFull(iso: string | null) {
  if (!iso) return null
  return new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })
}

export default async function TermoDesligamentoPage({ params }: Props) {
  const { slug, personId, terminationId } = await params

  const supabase = await createClient()
  const { data: org } = await supabase.from('organizations').select('id, name').eq('slug', slug).single()
  if (!org) notFound()

  // Termo e entrevista de saída (sigilosa) — só gestão.
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { role } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (!isManagementRole(role ?? '')) notFound()

  const db = createAdminClient()
  const [{ data: pessoa }, { data: termo }] = await Promise.all([
    db.from('people').select('full_name').eq('id', personId).eq('organization_id', org.id).single(),
    db.from('staff_terminations').select('*').eq('id', terminationId).eq('organization_id', org.id).single(),
  ])
  if (!pessoa || !termo) notFound()

  let terminatedByName = 'Equipe de Desenvolvimento Humano'
  if (termo.terminated_by) {
    const { data: authUser } = await db.auth.admin.getUserById(termo.terminated_by)
    terminatedByName = authUser.user?.user_metadata?.full_name ?? authUser.user?.email ?? terminatedByName
  }

  const [request, { data: interview }, phone, hdrs, identity] = await Promise.all([
    termo.request_id ? getTerminationRequestById(org.id, termo.request_id) : Promise.resolve(null),
    db.from('staff_exit_interviews').select('token, status, answers, flagged, flag_reasons, filled_by, answered_at, verify_attempts')
      .eq('termination_id', terminationId).maybeSingle(),
    lookupPersonPhone(db, personId),
    headers(),
    getIdentityOptions(personId),
  ])
  const host = hdrs.get('x-forwarded-host') ?? hdrs.get('host') ?? 'www.sisgomission.com'
  const proto = hdrs.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  const interviewUrl = interview ? `${proto}://${host}/${slug}/entrevista-saida/${interview.token}` : null
  const answers = interview?.answers as ExitAnswers | null

  return (
    <div className="min-h-screen bg-gray-100 p-4 md:p-8 print:p-0 print:bg-white">
      <style dangerouslySetInnerHTML={{ __html: '@media print { @page { size: A4; margin: 2cm; } body { margin: 0; } }' }} />
      <PrintControls backHref={`/${slug}/pessoas/${personId}/acesso`} />

      <div className="mx-auto bg-white shadow-xl print:shadow-none w-full max-w-2xl print:max-w-none rounded-2xl print:rounded-none p-10 print:p-0 space-y-6">
        <div className="text-center border-b border-gray-100 pb-5">
          <p className="text-xs font-semibold tracking-[0.2em] text-gray-400 uppercase mb-1">{org.name}</p>
          <h1 className="text-2xl font-black text-gray-800">Termo de Desligamento</h1>
          <p className="text-xs text-gray-400 mt-1">Emitido em {formatDateFull(termo.created_at)}</p>
        </div>

        <p className="text-sm text-gray-700 leading-relaxed">
          Este termo formaliza o desligamento de <strong>{pessoa.full_name}</strong> das atividades de
          voluntariado em <strong>{org.name}</strong>
          {termo.last_unit_label ? <>, onde serviu em <strong>{termo.last_unit_label}</strong></> : null}.
        </p>

        <div className="rounded-xl border border-gray-100 bg-gray-50 p-4 space-y-2 text-sm">
          <p><span className="text-gray-400">Motivo:</span> {TERMINATION_REASON_LABELS[termo.reason_category] ?? termo.reason_category}</p>
          {termo.reason_text && <p><span className="text-gray-400">Detalhes:</span> {termo.reason_text}</p>}
          <p><span className="text-gray-400">Conversa prévia com a liderança:</span> {termo.had_prior_conversation ? 'Sim' : 'Não'}</p>
          {termo.agrees_with_leadership && <p><span className="text-gray-400">De acordo com a liderança:</span> {AGREES_LABEL[termo.agrees_with_leadership]}</p>}
          {termo.leader_name && <p><span className="text-gray-400">Líder responsável:</span> {termo.leader_name}</p>}
          <p><span className="text-gray-400">Registrado por:</span> {terminatedByName}</p>
        </div>

        <div className="rounded-xl border border-amber-100 bg-amber-50 p-4 text-xs text-amber-800 leading-relaxed">
          <p className="font-semibold mb-1">Sobre seus dados</p>
          <p>
            O acesso à plataforma foi encerrado nesta data. Seus dados cadastrais continuam retidos, de
            forma restrita, até <strong>{formatDateFull(termo.retained_until)}</strong> — prazo adotado pela
            instituição para eventual necessidade de defesa em processo administrativo ou judicial, conforme
            art. 16 da Lei Geral de Proteção de Dados (Lei 13.709/2018). Após esse prazo, os dados são
            avaliados para remoção ou anonimização.
          </p>
        </div>

        {/* Formalização: o envio do formulário pelo obreiro (sem assinatura presencial). */}
        <div className="rounded-xl border border-gray-100 p-4 space-y-2 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Formalização</p>
          {request?.formSubmittedAt ? (
            <>
              <TerminationSummary req={request} />
              <p className="text-xs text-gray-500 italic">Declaração aceita no envio: &ldquo;{declarationText(request.kind)}&rdquo;</p>
            </>
          ) : (
            <p className="text-gray-600">Desligamento registrado diretamente pela gestão da base, sem formulário do obreiro.</p>
          )}
        </div>
      </div>

      {interview && interviewUrl && (
        <div className="mx-auto mt-6 w-full max-w-2xl space-y-3 rounded-2xl bg-white p-6 shadow-xl print:hidden">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-900">Entrevista de saída</h2>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${interview.status === 'respondida' ? (interview.flagged ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700') : 'bg-gray-100 text-gray-600'}`}>
              {interview.status === 'respondida' ? (interview.flagged ? 'Respondida · pede atenção' : 'Respondida') : 'Aguardando resposta'}
            </span>
          </div>
          <p className="text-xs text-gray-500">Sigilosa: só o DH e a liderança da base veem as respostas — o líder direto não.</p>
          {interview.status === 'pendente' ? (
            <ExitInterviewLinkBox url={interviewUrl} phone={phone} firstName={pessoa.full_name.split(' ')[0]} orgName={org.name}
              orgId={org.id} slug={slug} personId={personId} terminationId={terminationId}
              canVerify={identity.cpf || identity.birth} locked={(interview.verify_attempts ?? 0) >= MAX_VERIFY_ATTEMPTS} />
          ) : answers && (
            <div className="space-y-3 text-sm">
              {(interview.flag_reasons ?? []).length > 0 && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {(interview.flag_reasons as string[]).map(f => <p key={f}>⚠ {f}</p>)}
                </div>
              )}
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                {EXIT_RATINGS.map(r => (
                  <div key={r.key} className="contents">
                    <dt className="text-gray-500">{r.label}</dt>
                    <dd className={`font-semibold ${(answers.ratings[r.key] ?? 0) <= 2 ? 'text-red-600' : 'text-gray-900'}`}>{answers.ratings[r.key]}/5</dd>
                  </div>
                ))}
              </dl>
              <p><span className="text-gray-500">Concorda com a condução do desligamento:</span> {CONCORDA_LABEL[answers.concorda]}</p>
              <p><span className="text-gray-500">Voltaria a servir aqui:</span> {VOLTARIA_LABEL[answers.voltaria]}</p>
              {answers.pontos_fortes && <p><span className="text-gray-500">O que a base faz bem:</span> {answers.pontos_fortes}</p>}
              {answers.melhorias && <p><span className="text-gray-500">O que poderia melhorar:</span> {answers.melhorias}</p>}
              {answers.aconteceu_algo && <p className="rounded-lg bg-red-50 p-2 text-red-800"><span className="font-semibold">Algo que a liderança precisa saber:</span> {answers.aconteceu_texto}</p>}
              {answers.quer_conversar && <p className="font-medium text-red-700">Quer conversar com alguém da liderança.</p>}
              {answers.outros && <p><span className="text-gray-500">Mais alguma coisa:</span> {answers.outros}</p>}
              <p className="text-xs text-gray-400">
                {interview.filled_by === 'dh' ? 'Preenchida pelo DH junto com a pessoa' : 'Respondida pela pessoa'}
                {interview.answered_at && ` em ${new Date(interview.answered_at).toLocaleDateString('pt-BR')}`}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
