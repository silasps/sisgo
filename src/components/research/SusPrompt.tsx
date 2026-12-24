import Link from '@/components/ui/PrefetchLink'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { shouldPromptSurvey } from '@/lib/research/eligibility'
import type { UnitAccessContext } from '@/lib/auth/unit-access'
import { adiarSus } from '@/app/[slug]/avaliacao/actions'

// Convite do questionário trimestral no Início (só para líderes que ainda
// não responderam nem adiaram neste trimestre).
export async function SusPrompt({ slug, ctx }: { slug: string; ctx: UnitAccessContext }) {
  if (!(await shouldPromptSurvey(ctx))) return null
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3">
      <p className="min-w-0 flex-1 text-sm text-brand-900">
        <strong>Como está o SISGO para você?</strong> 10 frases, 2 minutos, sem o seu nome. Ajuda a decidir o que melhorar primeiro.
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <form action={adiarSus.bind(null, slug)}>
          <SubmitButton pendingText="…" className="rounded-lg px-3 py-2 text-xs font-medium text-brand-700 hover:bg-brand-100">Agora não</SubmitButton>
        </form>
        <Link href={`/${slug}/avaliacao`} className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-700">Responder</Link>
      </div>
    </div>
  )
}
