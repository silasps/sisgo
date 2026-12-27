import { DocumentsToSign } from './DocumentsToSign'
import { getOrgDocDict } from '@/lib/i18n/orgDocuments'

/** Tela do link da inscrição quando ela já foi enviada e só faltam assinaturas. */
export function SignOnlyPanel({ orgName, ...props }: { orgName: string } & React.ComponentProps<typeof DocumentsToSign>) {
  const d = getOrgDocDict(props.lang)
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b border-gray-100 bg-white px-4 pb-4 pt-[calc(1rem+env(safe-area-inset-top))] sm:px-6">
        <div className="mx-auto max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-widest text-gray-500">{orgName}</p>
          <h1 className="mt-0.5 text-lg font-bold text-gray-900">{d.only_title}</h1>
          <p className="mt-1 text-sm text-gray-600">{d.only_body}</p>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <DocumentsToSign {...props} />
      </main>
    </div>
  )
}
