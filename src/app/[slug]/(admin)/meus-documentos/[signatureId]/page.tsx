import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { isManagementRole } from '@/lib/auth/permissions'
import { Header } from '@/components/layout/Header'
import { DocumentBody } from '@/components/org-documents/DocumentBody'
import { getOrgDocDict } from '@/lib/i18n/orgDocuments'
import { normalizeDeclarations, normalizeSections, shortCode } from '@/lib/org-documents/catalog'
import { getAccountPersonIds } from '@/lib/org-documents/subject'
import { formatCpf } from '@/lib/school/eventForm'
import { PrintButton } from './PrintButton'

type Props = { params: Promise<{ slug: string; signatureId: string }> }
type Version = { title: string; version: number; format: string; sections: unknown; file_path: string | null; file_name: string | null; file_hash: string | null }

// Comprovante da assinatura: só a própria pessoa ou a gestão da instituição.
export default async function ComprovantePage({ params }: Props) {
  const { slug, signatureId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(signatureId)) notFound()
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id, name').eq('slug', slug).maybeSingle()
  if (!org) notFound()

  const [{ data: sig }, { role }, personIds] = await Promise.all([
    db.from('org_document_signatures').select('*, org_document_versions(title, version, format, sections, file_path, file_name, file_hash)')
      .eq('id', signatureId).eq('organization_id', org.id).eq('status', 'assinado').maybeSingle(),
    getCurrentOrganizationRole(supabase, user.id, org.id),
    getAccountPersonIds(db, org.id, user.id, user.email ?? null),
  ])
  if (!sig) notFound()
  const mine = !!sig.person_id && personIds.includes(sig.person_id)
  if (!mine && !isManagementRole(role)) notFound()

  const version = sig.org_document_versions as unknown as Version
  const { data: file } = version.file_path ? await db.storage.from('org-documents').createSignedUrl(version.file_path, 3600) : { data: null }
  const doc = (type: string | null, value: string | null) => type === 'passaporte' ? `Passaporte ${value}` : `CPF ${formatCpf(value ?? '')}`
  const rows: [string, string][] = [
    ['Instituição', org.name],
    ['Documento', `${version.title} (versão ${version.version})`],
    ['Assinado por', `${sig.signer_name} · ${doc(sig.signer_document_type, sig.signer_document)}`],
    ...(sig.guardian_name ? [['Responsável legal', `${sig.guardian_name} · ${doc('cpf', sig.guardian_document)}`] as [string, string]] : []),
    ['Data e hora', `${new Date(sig.signed_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} (horário de Brasília)`],
    ['Endereço IP', sig.ip ?? 'não registrado'],
    ['Aparelho', sig.user_agent ?? 'não registrado'],
    ['Código de conferência', shortCode(sig.signature_hash)],
    ['Impressão digital do texto', sig.content_hash ?? '—'],
  ]

  return (
    <>
      <Header title="Comprovante de assinatura" {...(!mine && sig.person_id ? { trail: [], backHref: `/${slug}/pessoas/${sig.person_id}/dados` } : {})} />
      <main className="max-w-3xl space-y-5 p-4 md:p-6 print:max-w-none print:p-0">
        <PrintButton />
        <section className="break-inside-avoid rounded-xl border border-gray-200 bg-white p-5 print:border-gray-400">
          <h1 className="text-lg font-bold text-gray-900">Comprovante de assinatura eletrônica</h1>
          <dl className="mt-4 space-y-2 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="grid gap-x-4 sm:grid-cols-[180px_1fr] print:grid-cols-[180px_1fr]">
                <dt className="text-gray-600">{k}</dt>
                <dd className="break-words font-medium text-gray-900">{v}</dd>
              </div>
            ))}
          </dl>
          <h2 className="mt-5 text-sm font-semibold text-gray-900">Declarações aceitas</h2>
          <ul className="mt-1 space-y-1 text-sm text-gray-800">{normalizeDeclarations(sig.declarations).map((t, i) => <li key={i}>☑ {t}</li>)}</ul>
        </section>
        <section className="rounded-xl border border-gray-200 bg-white p-5 print:border-0 print:p-0">
          <h2 className="mb-4 text-lg font-bold text-gray-900">{version.title}</h2>
          {version.format === 'pdf' ? (
            <div className="text-sm text-gray-700">
              <p>O texto assinado é o arquivo <strong>{version.file_name}</strong>.</p>
              <p className="mt-1 break-all text-xs text-gray-600">Impressão digital do arquivo: {version.file_hash}</p>
              {file?.signedUrl && <a href={file.signedUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex min-h-[40px] items-center rounded-lg border border-gray-200 px-4 font-medium text-gray-800 hover:bg-gray-50 print:hidden">Abrir o PDF assinado</a>}
            </div>
          ) : <DocumentBody sections={normalizeSections(version.sections)} d={getOrgDocDict('pt')} />}
        </section>
      </main>
    </>
  )
}
