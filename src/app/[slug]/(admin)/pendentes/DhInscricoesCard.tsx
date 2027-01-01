import Link from '@/components/ui/PrefetchLink'
import { EmptyState } from '@/components/ui/EmptyState'
import type { ApplicationTurnRow } from '@/lib/staff/applicationTurns'

/** Inscrições de obreiro em que o DH precisa fazer algo agora; cada ação abre na parte certa. */
export function DhInscricoesCard({ slug, rows }: { slug: string; rows: ApplicationTurnRow[] }) {
  const mine = rows.filter(r => r.dh.length > 0)
  const others = rows.length - mine.length
  return (
    <section className="overflow-hidden rounded-xl border border-amber-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-100 bg-amber-50 px-4 py-3">
        <h3 className="text-sm font-semibold text-amber-900">Pendências do DH nas inscrições ({mine.length})</h3>
        <Link href={`/${slug}/inscricoes?tab=obreiro&vez=${mine.length > 0 ? 'dh' : 'todas'}`} className="text-xs font-semibold text-amber-800 underline">
          Ver em Inscrições
        </Link>
      </div>
      {mine.length === 0 ? (
        <EmptyState compact title="Nada esperando o DH"
          description={others > 0 ? `${others} ${others === 1 ? 'inscrição depende' : 'inscrições dependem'} de outras pessoas. Quando responderem, aparece aqui.` : 'Quando alguém enviar o formulário de obreiro, aparece aqui.'} />
      ) : (
        <ul className="divide-y divide-gray-100">
          {mine.map(r => (
            <li key={r.id} className="px-4 py-3">
              <p className="text-sm font-semibold text-gray-900">
                {r.nome}{r.unidade && <span className="font-normal text-gray-600"> · {r.unidade}</span>}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {r.dh.map(a => (
                  <Link key={a.text} href={a.href}
                    className="inline-flex min-h-9 items-center rounded-full bg-amber-100 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-200">
                    {a.text} →
                  </Link>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
