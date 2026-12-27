import Link from '@/components/ui/PrefetchLink'
import { CheckCircle2, Circle, MessageCircle } from 'lucide-react'
import type { SubjectDocument } from '@/lib/org-documents/pending'

/** Situação de cada documento de uma pessoa, para a liderança e o DH. */
export function DocumentosStatusList({ slug, documents, showReceipts }: {
  slug: string
  documents: SubjectDocument[]
  /** Comprovante tem CPF e IP: só a gestão abre. */
  showReceipts: boolean
}) {
  return (
    <ul className="divide-y divide-gray-100">
      {documents.map(doc => (
        <li key={doc.id} className="flex items-start gap-3 py-3">
          {doc.status === 'assinado' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" aria-hidden />
            : doc.status === 'conversa' ? <MessageCircle className="mt-0.5 size-4 shrink-0 text-blue-600" aria-hidden />
            : <Circle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />}
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium text-gray-900">{doc.title}</p>
            <p className="text-xs text-gray-600">
              {doc.status === 'assinado'
                ? `Assinado em ${new Date(doc.signedAt!).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} (versão ${doc.signedVersion})`
                : doc.status === 'conversa' ? 'Pediu para conversar com o DH antes de assinar' : 'Falta ler e assinar'}
            </p>
            {doc.conversationNote && <p className="mt-1 whitespace-pre-line rounded-lg bg-blue-50 px-3 py-2 text-xs text-gray-800">{doc.conversationNote}</p>}
          </div>
          {showReceipts && doc.signatureId && (
            <Link href={`/${slug}/meus-documentos/${doc.signatureId}`} className="inline-flex min-h-[32px] shrink-0 items-center text-xs font-medium text-brand-700 hover:underline">
              Ver comprovante
            </Link>
          )}
        </li>
      ))}
    </ul>
  )
}
