import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { REVIEW_DAYS, type ReviewAnswers } from '@/lib/org-documents/review'
import { cancelarConferencia, criarConferencia } from './actions'
import { CopyReviewLink } from './CopyReviewLink'

export type ReviewRow = { id: string; token: string; reviewer_name: string; answers: ReviewAnswers; expires_at: string }
type Version = { id: string; version: number; title: string }

const fmt = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })

/** Link para a liderança ler os documentos publicados e responder, sem login. */
export function ReviewLinks({ slug, reviews, versions, currentIds }: { slug: string; reviews: ReviewRow[]; versions: Version[]; currentIds: string[] }) {
  return (
    <section id="conferencia" className="rounded-xl border border-gray-200 bg-white p-5">
      <h2 className="font-semibold text-gray-900">Pedir para alguém conferir</h2>
      <p className="mt-1 text-sm text-gray-600">
        Crie um link para a pessoa ler os documentos publicados como obreiros e alunos veem, e responder se está certo ou o que precisa mudar.
        Não precisa de login e não vale como assinatura. O link dura {REVIEW_DAYS} dias.
      </p>
      <form action={criarConferencia.bind(null, slug)} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-[200px] flex-1 text-sm font-medium text-gray-700">Nome de quem vai conferir
          <input name="reviewer" required maxLength={120} className="mt-1 min-h-[40px] w-full rounded-lg border border-gray-200 px-3 text-sm text-gray-900" />
        </label>
        <SubmitButton className="min-h-[40px] rounded-lg bg-brand-500 px-4 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-60">Criar link</SubmitButton>
      </form>
      {reviews.length > 0 && (
        <ul className="mt-4 divide-y divide-gray-100">
          {reviews.map(r => {
            const expired = new Date(r.expires_at) < new Date()
            const answers = Object.entries(r.answers ?? {}).sort((a, b) => a[1].at.localeCompare(b[1].at))
            const done = currentIds.filter(id => r.answers?.[id]).length
            return (
              <li key={r.id} className="space-y-3 py-4">
                <div>
                  <p className="text-sm font-semibold text-gray-900">{r.reviewer_name}</p>
                  <p className="text-xs text-gray-600">{done} de {currentIds.length} conferidos · {expired ? 'link vencido' : `link vale até ${fmt(r.expires_at)}`}</p>
                </div>
                {answers.length > 0 && (
                  <ul className="space-y-2">
                    {answers.map(([versionId, a]) => {
                      const v = versions.find(x => x.id === versionId)
                      return (
                        <li key={versionId} className={`rounded-lg p-3 text-sm ${a.status === 'ok' ? 'bg-green-50 text-green-900' : 'bg-amber-50 text-amber-900'}`}>
                          <p className="font-medium">{v ? `${v.title} (versão ${v.version})` : 'Documento removido'}: {a.status === 'ok' ? 'está certo' : 'precisa mudar'} <span className="font-normal">· {fmt(a.at)}</span></p>
                          {a.note && <p className="mt-1 whitespace-pre-line break-words">{a.note}</p>}
                        </li>
                      )
                    })}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  {!expired && <CopyReviewLink path={`/${slug}/conferencia/${r.token}`} />}
                  <form action={cancelarConferencia.bind(null, slug, r.id)}>
                    <ConfirmSubmitButton confirmMessage={answers.length ? 'Excluir este link? As respostas dele também serão apagadas.' : 'Excluir este link? Quem o recebeu não consegue mais abrir.'}
                      loadingLabel="Excluindo…" className="min-h-[40px] rounded-lg border border-red-200 px-4 text-sm font-medium text-red-700 hover:bg-red-50">Excluir link</ConfirmSubmitButton>
                  </form>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
