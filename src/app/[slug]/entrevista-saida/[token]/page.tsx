import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { shareMetadata, getShareOrg } from '@/lib/shareMetadata'
import { createAdminClient } from '@/lib/supabase/admin'
import { MAX_VERIFY_ATTEMPTS } from '@/lib/staff/terminationPolicy'
import { getIdentityOptions, isLinkVerified } from '@/lib/staff/terminationLink'
import { IdentityGate } from '@/components/staff/termination/IdentityGate'
import { ExitInterviewForm } from './ExitInterviewForm'

// Entrevista de saída — link sem login (o acesso da pessoa já foi encerrado
// no desligamento). Sigilosa: só DH e liderança da base veem as respostas.
// Link pessoal: antes das perguntas a pessoa confirma CPF ou data de
// nascimento (lib/staff/terminationLink; 5 tentativas, depois trava).
type Props = { params: Promise<{ slug: string; token: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const org = await getShareOrg(slug)
  return shareMetadata(slug, {
    title: `Como foi seu tempo${org ? ` na ${org.name}` : ' aqui'}?`,
    description: 'Perguntas rápidas e sigilosas sobre a sua experiência servindo na base.',
    noindex: true,
  })
}

export default async function EntrevistaSaidaPage({ params }: Props) {
  const { slug, token } = await params
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id, name').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { data: interview } = await db.from('staff_exit_interviews').select('status, person_id, verify_attempts, people(full_name)')
    .eq('token', token).eq('organization_id', org.id).maybeSingle()
  if (!interview) notFound()
  const firstName = ((interview.people as unknown as { full_name: string } | null)?.full_name ?? '').split(' ')[0]
  const verified = interview.status === 'pendente' && await isLinkVerified('interview', org.id, token, interview.person_id)
  const identity = interview.status === 'pendente' && !verified ? await getIdentityOptions(interview.person_id) : null

  return (
    <div className="min-h-dvh bg-gray-50 px-4 py-8">
      <div className="mx-auto w-full max-w-xl space-y-5">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gray-400">{org.name}</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">Como foi seu tempo aqui{firstName ? `, ${firstName}` : ''}?</h1>
        </div>
        {interview.status === 'respondida' ? (
          <div className="rounded-xl border border-green-200 bg-green-50 p-6 text-center text-sm text-green-800">
            Obrigado por responder! O seu retorno ajuda a base a cuidar melhor de quem vem depois.
          </div>
        ) : identity ? (
          interview.verify_attempts >= MAX_VERIFY_ATTEMPTS ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
              Esse link foi travado depois de várias tentativas erradas. Peça um novo link ao DH.
            </div>
          ) : !identity.cpf && !identity.birth ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
              Não conseguimos confirmar quem você é por este link. Fale com o DH.
            </div>
          ) : (
            <IdentityGate scope="interview" slug={slug} token={token} cpf={identity.cpf} birth={identity.birth} />
          )
        ) : (
          <>
            <p className="text-center text-sm text-gray-500">
              Obrigado por ter servido com a gente. São perguntas rápidas — conte o que foi bom e o que poderia ser melhor.
              <strong className="block mt-1 font-medium text-gray-700">É sigiloso: só a liderança da base vê as respostas.</strong>
            </p>
            <ExitInterviewForm token={token} />
          </>
        )}
      </div>
    </div>
  )
}
