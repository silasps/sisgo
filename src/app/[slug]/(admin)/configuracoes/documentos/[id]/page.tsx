import { notFound } from 'next/navigation'
import Link from '@/components/ui/PrefetchLink'
import { Header } from '@/components/layout/Header'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'
import { DocumentBody } from '@/components/org-documents/DocumentBody'
import { getOrgDocDict } from '@/lib/i18n/orgDocuments'
import { getDocKind, normalizeDeclarations, normalizeSections, type DocAudience, type DocFormat } from '@/lib/org-documents/catalog'
import { computeCoverage, getAudiencePeople, getOrgSignatures } from '@/lib/org-documents/coverage'
import { validVersionIds } from '@/lib/org-documents/pending'
import { requireDocumentManager } from '../auth'
import { arquivarDocumento, criarNovaVersao, descartarRascunho } from '../actions'
import { DocumentEditor } from './DocumentEditor'
import { PublicoForm } from './PublicoForm'

type Props = { params: Promise<{ slug: string; id: string }> }
type VersionRow = {
  id: string; version: number; status: string; title: string; format: DocFormat; sections: unknown; declarations: unknown
  file_path: string | null; file_name: string | null; requires_resign: boolean; published_at: string | null
}

const fmt = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })

export default async function DocumentoPage({ params }: Props) {
  const { slug, id } = await params
  const ctx = await requireDocumentManager(slug)
  if (!ctx || !/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const { db, orgId } = ctx

  const [{ data: doc }, { data: versionData }, people, signatures] = await Promise.all([
    db.from('org_documents').select('*').eq('id', id).eq('organization_id', orgId).maybeSingle(),
    db.from('org_document_versions').select('*').eq('document_id', id).eq('organization_id', orgId).order('version', { ascending: false }),
    getAudiencePeople(db, orgId),
    getOrgSignatures(db, orgId, id),
  ])
  if (!doc) notFound()
  const versions = (versionData ?? []) as VersionRow[]
  const draft = versions.find(v => v.status === 'rascunho') ?? null
  const published = versions.filter(v => v.status === 'publicado')
  const current = published.find(v => v.id === doc.current_version_id) ?? null
  const kind = getDocKind(doc.kind)
  const paths = [...new Set([draft?.file_path, current?.file_path].filter((p): p is string => !!p))]
  const { data: signed } = paths.length ? await db.storage.from('org-documents').createSignedUrls(paths, 3600) : { data: [] }
  const urlOf = (path: string | null | undefined) => signed?.find(s => s.path === path)?.signedUrl ?? null

  const cov = current && doc.requires_signature ? computeCoverage(doc.audience as DocAudience[], published, people, signatures) : null
  const valid = validVersionIds(published)
  const owner = (s: typeof signatures[number]) => s.person_id ?? s.staff_application_id ?? s.school_application_id
  const signedIds = new Set(signatures.filter(s => s.status === 'assinado' && valid.has(s.version_id)).map(owner))
  const talks = signatures.filter(s => s.status === 'conversa_solicitada' && valid.has(s.version_id) && !signedIds.has(owner(s)))
  const talkIds = [...new Set(talks.map(t => t.person_id).filter((p): p is string => !!p))]
  const { data: talkPeople } = talkIds.length ? await db.from('people').select('id, full_name').in('id', talkIds) : { data: [] }
  const talkHref = (t: typeof talks[number]) => t.staff_application_id ? `/${slug}/inscricoes/formulario-obreiro/${t.staff_application_id}#documentos-assinaturas`
    : t.school_application_id ? `/${slug}/inscricoes/formulario/${t.school_application_id}` : `/${slug}/pessoas/${t.person_id}/dados#documentos-assinaturas`
  const d = getOrgDocDict('pt')

  return (
    <>
      <Header title={doc.title} />
      <main className="max-w-3xl space-y-5 p-4 md:p-6">
        {doc.archived_at && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700">
            Documento arquivado: ninguém precisa assinar. As assinaturas continuam guardadas.
            <form action={arquivarDocumento.bind(null, slug, id, false)}>
              <SubmitButton className="min-h-[40px] rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium">Reativar</SubmitButton>
            </form>
          </div>
        )}

        {draft && !doc.archived_at && (
          <DocumentEditor
            key={draft.id}
            slug={slug} documentId={id} kind={kind.kind} version={draft.version} hasPublished={!!current}
            initial={{ title: draft.title, format: draft.format, sections: normalizeSections(draft.sections), declarations: normalizeDeclarations(draft.declarations) }}
            fileName={draft.file_name} fileUrl={urlOf(draft.file_path)}
          />
        )}

        <PublicoForm slug={slug} documentId={id} audience={doc.audience} requiresSignature={doc.requires_signature} summary={doc.summary ?? ''} published={!!current} />

        {cov && (
          <section className="rounded-xl border border-gray-200 bg-white p-5">
            <h2 className="font-semibold text-gray-900">Assinaturas</h2>
            <p className="mt-1 text-sm text-gray-700">Assinaram <strong>{cov.signed}</strong> de {cov.total} pessoas com cadastro ativo.</p>
            {talks.length > 0 && (
              <div className="mt-3 rounded-lg bg-blue-50 p-3">
                <p className="text-sm font-semibold text-blue-900">Pediram para conversar antes de assinar</p>
                <ul className="mt-1 space-y-1 text-sm">
                  {talks.map(t => (
                    <li key={t.id}>
                      <Link href={talkHref(t)} className="font-medium text-blue-800 underline">{talkPeople?.find(p => p.id === t.person_id)?.full_name ?? 'Inscrição em andamento'}</Link>
                      <span className="text-xs text-gray-600"> · {fmt(t.signed_at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {cov.missing.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium text-brand-700">Ver quem falta ({cov.missing.length})</summary>
                <ul className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                  {cov.missing.map(p => (
                    <li key={p.personId}><Link href={`/${slug}/pessoas/${p.personId}/dados#documentos-assinaturas`} className="text-sm text-gray-700 hover:underline">{p.name}</Link></li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}

        {current && (
          <section className="rounded-xl border border-gray-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-gray-900">Versão publicada ({current.version})</h2>
              <span className="text-xs text-gray-500">em {fmt(current.published_at!)}</span>
            </div>
            {!draft && !doc.archived_at && (
              <form action={criarNovaVersao.bind(null, slug, id)} className="mt-3">
                <SubmitButton pendingText="Criando…" className="min-h-[40px] rounded-lg bg-brand-50 px-4 text-sm font-medium text-brand-700 hover:bg-brand-100">Editar (cria nova versão)</SubmitButton>
              </form>
            )}
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-medium text-brand-700">Ver o conteúdo</summary>
              <div className="mt-3">
                {current.format === 'pdf'
                  ? <a href={urlOf(current.file_path) ?? '#'} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-brand-700 underline">Abrir {current.file_name ?? 'o PDF'}</a>
                  : <DocumentBody sections={normalizeSections(current.sections)} d={d} />}
              </div>
            </details>
            {published.length > 1 && (
              <p className="mt-3 text-xs text-gray-500">
                Versões anteriores: {published.filter(v => v.id !== current.id).map(v => `${v.version} (${fmt(v.published_at!)})`).join(', ')}
              </p>
            )}
          </section>
        )}

        {!doc.archived_at && (
          <div className="flex flex-wrap gap-3">
            {draft && (
              <form action={descartarRascunho.bind(null, slug, id)}>
                <ConfirmSubmitButton confirmMessage={current ? 'Descartar este rascunho? A versão publicada continua valendo.' : 'Excluir este documento? Ele ainda não foi publicado e o texto será perdido.'}
                  loadingLabel="Excluindo…" className="min-h-[40px] rounded-lg border border-red-200 px-4 text-sm font-medium text-red-700 hover:bg-red-50">
                  {current ? 'Descartar rascunho' : 'Excluir documento'}
                </ConfirmSubmitButton>
              </form>
            )}
            {current && (
              <form action={arquivarDocumento.bind(null, slug, id, true)}>
                <ConfirmSubmitButton confirmMessage="Arquivar este documento? Ninguém mais precisará assinar. As assinaturas já feitas continuam guardadas."
                  className="min-h-[40px] rounded-lg border border-gray-200 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50">Arquivar</ConfirmSubmitButton>
              </form>
            )}
          </div>
        )}
      </main>
    </>
  )
}
