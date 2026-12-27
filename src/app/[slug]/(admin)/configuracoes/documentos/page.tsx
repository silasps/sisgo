import { notFound } from 'next/navigation'
import { FileText } from 'lucide-react'
import Link from '@/components/ui/PrefetchLink'
import { Header } from '@/components/layout/Header'
import { EmptyState } from '@/components/ui/EmptyState'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { AUDIENCE_LABELS, DOC_KINDS, type DocAudience } from '@/lib/org-documents/catalog'
import { computeCoverage, getAudiencePeople, getOrgSignatures } from '@/lib/org-documents/coverage'
import { validVersionIds } from '@/lib/org-documents/pending'
import { requireDocumentManager } from './auth'
import { criarDocumento } from './actions'
import { ReviewLinks, type ReviewRow } from './ReviewLinks'

type Props = { params: Promise<{ slug: string }> }
type DocRow = { id: string; kind: string; title: string; summary: string | null; audience: DocAudience[]; requires_signature: boolean; current_version_id: string | null; archived_at: string | null }
type VersionRow = { id: string; document_id: string; version: number; title: string; status: string; requires_resign: boolean }

export default async function DocumentosPage({ params }: Props) {
  const { slug } = await params
  const ctx = await requireDocumentManager(slug)
  if (!ctx) notFound()
  const { db, orgId } = ctx

  const [{ data: docData }, { data: versionData }, people, signatures, { data: reviews }] = await Promise.all([
    db.from('org_documents').select('id, kind, title, summary, audience, requires_signature, current_version_id, archived_at')
      .eq('organization_id', orgId).order('position').order('created_at'),
    db.from('org_document_versions').select('id, document_id, version, title, status, requires_resign').eq('organization_id', orgId),
    getAudiencePeople(db, orgId),
    getOrgSignatures(db, orgId),
    db.from('org_document_reviews').select('id, token, reviewer_name, answers, expires_at').eq('organization_id', orgId).order('created_at', { ascending: false }),
  ])
  const docs = (docData ?? []) as DocRow[]
  const versions = (versionData ?? []) as VersionRow[]
  const active = docs.filter(d => !d.archived_at)
  const archived = docs.filter(d => d.archived_at)
  const suggested = DOC_KINDS.filter(k => k.kind === 'outro' || !active.some(d => d.kind === k.kind))

  return (
    <>
      <Header title="Documentos e termos" />
      <main className="max-w-3xl space-y-6 p-4 md:p-6">
        <p className="text-sm text-gray-600">
          O que obreiros e alunos precisam ler e assinar. Quem se inscreve assina na última etapa do formulário;
          quem já está aqui recebe um aviso ao entrar no sistema.
        </p>

        {active.length === 0 ? (
          <EmptyState icon={FileText} title="Nenhum documento ainda"
            description="Escolha abaixo por onde começar. Nada é pedido às pessoas até você publicar." />
        ) : (
          <ul className="space-y-3">
            {active.map(doc => {
              const mine = versions.filter(v => v.document_id === doc.id)
              const published = mine.filter(v => v.status === 'publicado')
              const hasDraft = mine.some(v => v.status === 'rascunho')
              const current = published.find(v => v.id === doc.current_version_id)
              const docSignatures = signatures.filter(s => s.document_id === doc.id)
              const cov = current && doc.requires_signature ? computeCoverage(doc.audience, published, people, docSignatures) : null
              const valid = validVersionIds(published)
              const signedBy = (s: typeof docSignatures[number]) => s.person_id ?? s.staff_application_id ?? s.school_application_id
              const signedIds = new Set(docSignatures.filter(s => s.status === 'assinado' && valid.has(s.version_id)).map(signedBy))
              const talks = new Set(docSignatures.filter(s => s.status === 'conversa_solicitada' && valid.has(s.version_id) && !signedIds.has(signedBy(s))).map(signedBy)).size
              return (
                <li key={doc.id}>
                  <Link href={`/${slug}/configuracoes/documentos/${doc.id}`} className="block rounded-xl border border-gray-200 bg-white p-5 hover:border-brand-300">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold text-gray-900">{doc.title}</h2>
                      {current
                        ? <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-800">Publicado</span>
                        : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">Rascunho</span>}
                      {current && hasDraft && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">Nova versão em rascunho</span>}
                    </div>
                    <p className="mt-1 text-xs text-gray-500">{doc.audience.map(a => AUDIENCE_LABELS[a]).join(' · ')}{!doc.requires_signature && ' · só consulta'}</p>
                    {cov && <p className="mt-2 text-sm text-gray-700">Assinaram <strong>{cov.signed}</strong> de {cov.total}</p>}
                    {talks > 0 && <p className="mt-1 text-sm font-medium text-blue-800">{talks === 1 ? '1 pessoa pediu' : `${talks} pessoas pediram`} para conversar antes de assinar</p>}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}

        {active.some(d => d.current_version_id) && (
          <ReviewLinks slug={slug} reviews={(reviews ?? []) as ReviewRow[]} versions={versions}
            currentIds={active.flatMap(d => d.current_version_id ?? [])} />
        )}

        <section>
          <h2 className="mb-3 font-semibold text-gray-900">Adicionar documento</h2>
          <ul className="space-y-3">
            {suggested.map(k => (
              <li key={k.kind} className="rounded-xl border border-dashed border-gray-300 bg-white p-4">
                <p className="text-sm font-semibold text-gray-900">{k.label}</p>
                <p className="mt-0.5 text-sm text-gray-500">{k.description}</p>
                <form action={criarDocumento.bind(null, slug)} className="mt-3 flex flex-wrap gap-2">
                  <input type="hidden" name="kind" value={k.kind} />
                  <SubmitButton name="format" value="secoes" pendingText="Criando…"
                    className="min-h-[40px] rounded-lg bg-brand-50 px-4 text-sm font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-60">Escrever por seções</SubmitButton>
                  <SubmitButton name="format" value="pdf" pendingText="Criando…"
                    className="min-h-[40px] rounded-lg border border-gray-200 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">Enviar PDF</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </section>

        {archived.length > 0 && (
          <details className="rounded-xl border border-gray-200 bg-white p-4">
            <summary className="cursor-pointer text-sm font-medium text-gray-700">Arquivados ({archived.length})</summary>
            <ul className="mt-3 space-y-2">
              {archived.map(doc => (
                <li key={doc.id}><Link href={`/${slug}/configuracoes/documentos/${doc.id}`} className="text-sm text-brand-700 hover:underline">{doc.title}</Link></li>
              ))}
            </ul>
          </details>
        )}
      </main>
    </>
  )
}
