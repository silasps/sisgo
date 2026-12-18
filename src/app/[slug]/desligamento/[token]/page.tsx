import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { shareMetadata, getShareOrg } from '@/lib/shareMetadata'
import { createAdminClient } from '@/lib/supabase/admin'
import { REQUEST_KIND_LABEL, type RequestKind } from '@/lib/staff/leavePolicy'
import { MAX_VERIFY_ATTEMPTS } from '@/lib/staff/terminationPolicy'
import { getIdentityOptions, isLinkVerified } from '@/lib/staff/terminationLink'
import { ExitInterviewForm } from '../../entrevista-saida/[token]/ExitInterviewForm'
import { IdentityGate } from '@/components/staff/termination/IdentityGate'
import { LinkTerminationForm } from './LinkTerminationForm'

// Formulário de desligamento por link (sem login), gerado pelo DH ou pelo
// líder para UMA pessoa: ela confirma CPF ou data de nascimento, preenche o
// formulário e, no desligamento definitivo, responde a entrevista de saída
// na mesma tela. O pedido vai direto pro DH concluir.
type Props = { params: Promise<{ slug: string; token: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const org = await getShareOrg(slug)
  return shareMetadata(slug, {
    title: `Formulário de saída${org ? ` · ${org.name}` : ''}`,
    description: 'Link pessoal para preencher o formulário de desligamento ou afastamento.',
    noindex: true,
  })
}

function Shell({ orgName, title, children }: { orgName: string; title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-gray-50 px-4 py-8">
      <div className="mx-auto w-full max-w-xl space-y-5">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gray-400">{orgName}</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">{title}</h1>
        </div>
        {children}
      </div>
    </div>
  )
}

const notice = (tone: 'green' | 'gray' | 'amber', text: string) => (
  <div className={`rounded-xl border p-6 text-center text-sm ${tone === 'green' ? 'border-green-200 bg-green-50 text-green-800' : tone === 'amber' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-gray-200 bg-white text-gray-600'}`}>
    {text}
  </div>
)

export default async function DesligamentoPorLinkPage({ params }: Props) {
  const { slug, token } = await params
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id, name').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { data: req } = await db.from('staff_termination_requests')
    .select('id, person_id, status, kind, leave_ends_on, keep_room, form_verify_attempts, people(full_name)')
    .eq('form_token', token).eq('organization_id', org.id).maybeSingle()
  if (!req) notFound()

  const firstName = ((req.people as unknown as { full_name: string } | null)?.full_name ?? '').split(' ')[0]
  const kind = (req.kind ?? 'definitivo') as RequestKind
  const word = REQUEST_KIND_LABEL[kind].toLowerCase()
  const { data: interview } = await db.from('staff_exit_interviews').select('token, status').eq('request_id', req.id).maybeSingle()
  const interviewPending = interview?.status === 'pendente'
  const formTitle = `Formulário de ${word}`

  if (req.status === 'cancelado' || (req.status !== 'aguardando_formulario' && !interviewPending)) {
    return (
      <Shell orgName={org.name} title={formTitle}>
        {req.status === 'cancelado'
          ? notice('gray', 'Esse link não está mais valendo. Se tiver dúvida, fale com o DH.')
          : notice('green', `Obrigado${firstName ? `, ${firstName}` : ''}! O formulário foi enviado e o DH vai concluir o processo.`)}
      </Shell>
    )
  }

  if (!(await isLinkVerified('form', org.id, token, req.person_id))) {
    const identity = await getIdentityOptions(req.person_id)
    return (
      <Shell orgName={org.name} title={`Olá${firstName ? `, ${firstName}` : ''}`}>
        {req.form_verify_attempts >= MAX_VERIFY_ATTEMPTS
          ? notice('amber', 'Esse link foi travado depois de várias tentativas erradas. Peça um novo link ao DH.')
          : !identity.cpf && !identity.birth
          ? notice('amber', 'Não conseguimos confirmar quem você é por este link. Fale com o DH.')
          : <IdentityGate scope="form" slug={slug} token={token} cpf={identity.cpf} birth={identity.birth} />}
      </Shell>
    )
  }

  if (req.status === 'aguardando_formulario') {
    return (
      <Shell orgName={org.name} title={formTitle}>
        <p className="text-center text-sm text-gray-500">
          {firstName ? `${firstName}, s` : 'S'}ão perguntas rápidas. O envio, com a declaração marcada, formaliza o pedido: não precisa assinar nada.
        </p>
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <LinkTerminationForm orgId={org.id} slug={slug} token={token} kind={kind} endsOn={req.leave_ends_on} keepRoom={req.keep_room} />
        </div>
      </Shell>
    )
  }

  // Formulário enviado; falta a entrevista de saída (desligamento definitivo).
  return (
    <Shell orgName={org.name} title={`Como foi seu tempo aqui${firstName ? `, ${firstName}` : ''}?`}>
      {notice('green', 'Formulário enviado! Só mais um passo.')}
      <p className="text-center text-sm text-gray-500">
        Obrigado por ter servido com a gente. São perguntas rápidas: conte o que foi bom e o que poderia ser melhor.
        <strong className="mt-1 block font-medium text-gray-700">É sigiloso: só a liderança da base vê as respostas.</strong>
      </p>
      <ExitInterviewForm token={interview!.token} />
    </Shell>
  )
}
