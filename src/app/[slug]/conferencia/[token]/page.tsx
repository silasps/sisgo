import type { Metadata } from 'next'
import { shareMetadata } from '@/lib/shareMetadata'
import { getReviewDocuments, loadReview } from '@/lib/org-documents/review'
import { ReviewList } from './ReviewList'

type Props = { params: Promise<{ slug: string; token: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  return shareMetadata(slug, {
    title: 'Documentos para conferir',
    description: 'Leia os documentos como obreiros e alunos veem e diga se está certo ou o que precisa mudar.',
    noindex: true,
  })
}

export default async function ConferenciaPage({ params }: Props) {
  const { slug, token } = await params
  const review = await loadReview(slug, token)
  if (!review) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-bold text-gray-900">Este link não vale mais</h1>
          <p className="mt-2 text-sm text-gray-600">Ele venceu ou foi cancelado. Peça outro a quem enviou.</p>
        </div>
      </main>
    )
  }
  const documents = await getReviewDocuments(review)
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-100 bg-white px-4 pb-4 pt-[calc(1rem+env(safe-area-inset-top))] sm:px-6">
        <div className="mx-auto max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-gray-500">{review.orgName}</p>
          <h1 className="mt-0.5 text-lg font-bold text-gray-900">Documentos para conferir</h1>
          <p className="mt-1 text-sm text-gray-600">
            {review.reviewerName}, leia cada documento como obreiros e alunos veem. No fim, diga se está certo ou o que precisa mudar. Aqui você não assina nada.
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        {documents.length === 0
          ? <p className="text-sm text-gray-600">Nenhum documento publicado no momento. Fale com quem enviou o link.</p>
          : <ReviewList slug={slug} token={token} documents={documents} />}
      </main>
    </div>
  )
}
