import { notFound, redirect } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { SUS_ITEMS, SUS_SCALE, currentPeriod, periodLabel } from '@/lib/research/usage'
import { isSurveyEligible } from '@/lib/research/eligibility'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { responderSus } from './actions'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ ok?: string; erro?: string }>
}

// Questionário SUS trimestral dos líderes (10 frases, escala de 1 a 5).
// Fora do (admin) para a pessoa responder sem o menu ao lado; anônimo — ver
// actions.ts e a migration 194.
export default async function AvaliacaoPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { ok, erro } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id, name').eq('slug', slug).maybeSingle()
  if (!org) notFound()
  const { role, preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  const ctx = { userId: user.id, orgId: org.id, role, preview }
  const period = currentPeriod()
  const [eligible, { data: status }] = await Promise.all([
    isSurveyEligible(ctx),
    db.from('usability_survey_status').select('answered').eq('organization_id', org.id).eq('user_id', user.id).eq('period', period).maybeSingle(),
  ])

  const shell = (content: React.ReactNode) => (
    <main className="min-h-dvh bg-gray-50 px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-5">
        <Link href={`/${slug}/dashboard`} className="text-sm text-gray-500 hover:text-gray-800">← Voltar ao Início</Link>
        {content}
      </div>
    </main>
  )

  if (ok || status?.answered) {
    return shell(
      <div className="rounded-xl border border-green-200 bg-white p-6 text-center">
        <h1 className="text-lg font-semibold text-gray-900">Obrigado!</h1>
        <p className="mt-1 text-sm text-gray-600">Sua resposta do {periodLabel(period)} foi registrada, sem o seu nome. Perguntamos de novo no próximo trimestre.</p>
      </div>,
    )
  }
  if (!eligible || preview) {
    return shell(<p className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">Este questionário é para quem lidera uma área do sistema.</p>)
  }

  return shell(
    <form action={responderSus.bind(null, slug)} className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Como está o SISGO para você?</h1>
        <p className="mt-1 text-sm text-gray-600">
          10 frases, cerca de 2 minutos. Marque o quanto você concorda com cada uma, pensando no uso do dia a dia.
          A resposta é <strong>anônima</strong>: guardamos só o tipo de papel (por exemplo, liderança), nunca o seu nome.
        </p>
      </div>
      {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Falta responder alguma frase.</p>}
      <ol className="space-y-3">
        {SUS_ITEMS.map((item, i) => (
          <li key={i} className="rounded-xl border border-gray-200 bg-white p-4">
            <fieldset>
              <legend className="text-sm font-medium text-gray-900">{i + 1}. {item}</legend>
              <div className="mt-3 grid grid-cols-5 gap-1.5">
                {SUS_SCALE.map((label, v) => (
                  <label key={label} className="flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-gray-200 px-1 py-2 text-center text-[11px] leading-tight text-gray-600 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-800 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400">
                    <input type="radio" name={`q${i + 1}`} value={v + 1} required className="sr-only" />
                    <span className="text-base font-semibold">{v + 1}</span>
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <label htmlFor="comment" className="text-sm font-medium text-gray-900">Quer contar o que mais atrapalha ou ajuda? (opcional)</label>
        <textarea id="comment" name="comment" rows={3} maxLength={1000} className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" placeholder="Ex.: demoro para achar onde aprovar inscrições" />
        <p className="mt-1 text-[11px] text-gray-500">Evite escrever nomes de pessoas: o comentário também é anônimo.</p>
      </div>
      <SubmitButton pendingText="Enviando…" className="w-full rounded-lg bg-brand-600 px-4 py-3 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
        Enviar respostas
      </SubmitButton>
    </form>,
  )
}
