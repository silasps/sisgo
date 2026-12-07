import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createAdminClient } from '@/lib/supabase/admin'
import { ExitInterviewForm } from './ExitInterviewForm'

// Entrevista de saída — link sem login (o acesso da pessoa já foi encerrado
// no desligamento). Sigilosa: só DH e liderança da base veem as respostas.
type Props = { params: Promise<{ slug: string; token: string }> }

export const metadata: Metadata = { title: 'Como foi seu tempo aqui?', robots: { index: false } }

export default async function EntrevistaSaidaPage({ params }: Props) {
  const { slug, token } = await params
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id, name').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { data: interview } = await db.from('staff_exit_interviews').select('status, people(full_name)')
    .eq('token', token).eq('organization_id', org.id).maybeSingle()
  if (!interview) notFound()
  const firstName = ((interview.people as unknown as { full_name: string } | null)?.full_name ?? '').split(' ')[0]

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
