import type { SubjectDocument } from '@/lib/org-documents/pending'

/** Versão impressa do formulário: um espaço de assinatura por documento. */
export function DocumentsPrintList({ documents }: { documents: SubjectDocument[] }) {
  return (
    <ul className="space-y-6">
      {documents.map(doc => (
        <li key={doc.id} className="break-inside-avoid rounded-xl border border-gray-200 p-4 text-sm text-gray-700">
          <p className="font-semibold text-gray-900">{doc.title}</p>
          <ul className="mt-2 space-y-1">{doc.declarations.map((text, i) => <li key={i}>☐ {text}</li>)}</ul>
          <p className="mt-8 border-t border-gray-400 pt-1 text-xs">Assinatura e data</p>
        </li>
      ))}
    </ul>
  )
}
