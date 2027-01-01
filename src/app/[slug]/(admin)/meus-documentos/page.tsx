import { isSimulatingRole } from '@/lib/role-preview'
import { notFound, redirect } from 'next/navigation'
import { FileText } from 'lucide-react'
import Link from '@/components/ui/PrefetchLink'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { Header } from '@/components/layout/Header'
import { EmptyState } from '@/components/ui/EmptyState'
import { DocumentsToSign } from '@/components/org-documents/DocumentsToSign'
import { getCurrentOrganizationRole } from '@/lib/auth/org-role'
import { getPreviewAudiences, getSubjectDocuments } from '@/lib/org-documents/pending'
import { resolveDocSubject } from '@/lib/org-documents/subject'

type Props = { params: Promise<{ slug: string }> }

export default async function MeusDocumentosPage({ params }: Props) {
  const { slug } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const db = createAdminClient()
  const { data: org } = await db.from('organizations').select('id').eq('slug', slug).maybeSingle()
  if (!org) notFound()

  // "Visualizar como": o que uma pessoa daquele papel recebe, sem assinar nada.
  const { preview } = await getCurrentOrganizationRole(supabase, user.id, org.id)
  if (isSimulatingRole(preview)) {
    const docs = await getSubjectDocuments(db, { organizationId: org.id, audiences: await getPreviewAudiences(db, preview) })
    return (
      <>
        <Header title="Meus documentos" />
        <main className="max-w-3xl space-y-3 p-4 md:p-6">
          {docs.length === 0 ? (
            <EmptyState icon={FileText} title="Nenhum documento para este papel"
              description="Nenhum documento publicado é dirigido a quem tem este papel." cta={{ label: 'Voltar ao início', href: `/${slug}/dashboard` }} />
          ) : (
            <>
              <p className="text-sm text-gray-600">Estes são os documentos que uma pessoa com este papel recebe. Na visualização não dá para assinar.</p>
              {docs.map(d => (
                <div key={d.versionId} className="rounded-xl border border-gray-200 bg-white p-4">
                  <p className="font-semibold text-gray-900">{d.title}</p>
                  {d.summary && <p className="mt-0.5 text-sm text-gray-600">{d.summary}</p>}
                  <p className="mt-1 text-xs text-gray-500">{d.requiresSignature ? 'Para ler e assinar' : 'Para ler'}</p>
                </div>
              ))}
            </>
          )}
        </main>
      </>
    )
  }

  const subject = await resolveDocSubject(db, { tipo: 'conta', slug })
  if (!subject) {
    return (
      <>
        <Header title="Meus documentos" />
        <main className="max-w-3xl p-4 md:p-6">
          <EmptyState icon={FileText} title="Nenhum documento para você"
            description="Sua conta ainda não está ligada a um cadastro de obreiro ou aluno. Fale com o DH." cta={{ label: 'Voltar ao início', href: `/${slug}/dashboard` }} />
        </main>
      </>
    )
  }

  const personIds = subject.personIds!.filter((p): p is string => !!p)
  const [documents, { data: signatures }, { data: person }] = await Promise.all([
    getSubjectDocuments(db, subject),
    db.from('org_document_signatures').select('id, signed_at, org_document_versions(title, version)')
      .eq('organization_id', org.id).in('person_id', personIds).eq('status', 'assinado').order('signed_at', { ascending: false }),
    db.from('people').select('full_name').eq('id', personIds[0]).maybeSingle(),
  ])
  const signed = (signatures ?? []) as unknown as { id: string; signed_at: string; org_document_versions: { title: string; version: number } | null }[]

  return (
    <>
      <Header title="Meus documentos" />
      <main className="max-w-3xl space-y-6 p-4 md:p-6">
        {documents.length === 0 && signed.length === 0 ? (
          <EmptyState icon={FileText} title="Nenhum documento ainda"
            description="Quando a instituição publicar um termo ou manual para você, ele aparece aqui." cta={{ label: 'Voltar ao início', href: `/${slug}/dashboard` }} />
        ) : (
          <DocumentsToSign key={documents.map(d => d.versionId).join()} source={{ tipo: 'conta', slug }} documents={documents}
            defaultName={person?.full_name} defaultCpf={subject.knownCpf ?? undefined} isMinor={subject.isMinor} />
        )}

        {signed.length > 0 && (
          <section className="rounded-xl border border-gray-200 bg-white p-5">
            <h2 className="font-semibold text-gray-900">Comprovantes</h2>
            <p className="mt-0.5 text-sm text-gray-500">O texto exatamente como você assinou, para ler, imprimir ou salvar em PDF.</p>
            <ul className="mt-3 divide-y divide-gray-100">
              {signed.map(s => (
                <li key={s.id}>
                  <Link href={`/${slug}/meus-documentos/${s.id}`} className="flex min-h-[44px] items-center justify-between gap-3 py-2 text-sm hover:underline">
                    <span className="min-w-0 text-gray-900">{s.org_document_versions?.title} <span className="text-gray-500">(versão {s.org_document_versions?.version})</span></span>
                    <span className="shrink-0 text-xs text-gray-500">{new Date(s.signed_at).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  )
}
