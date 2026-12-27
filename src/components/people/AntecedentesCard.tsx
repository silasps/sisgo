import Link from '@/components/ui/PrefetchLink'
import { AlertTriangle, ShieldAlert } from 'lucide-react'
import { DocumentPreview } from '@/components/ui/DocumentPreview'
import { CopyField } from '@/components/ui/CopyField'
import { checkTypeShortLabel, missingCertidoes, formatFileSize, sortChecks } from '@/lib/background-checks/documents'
import type { AntecedenteCheck } from '@/lib/background-checks/loadWithUrls'

export type { AntecedenteCheck }

const STATUS_LABEL: Record<string, string> = {
  pendente: 'Pendente', solicitado: 'Solicitado', em_analise: 'Em análise',
  aprovado: 'Aprovado', reprovado: 'Reprovado', nao_aplicavel: 'Não aplicável',
}

function fmtDate(d: string) {
  return new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR')
}

// Antecedentes no cadastro da pessoa: a pendência fica aqui enquanto faltar
// certidão (inclusive depois de aprovada com justificativa), e as certidões
// anexadas aparecem em miniatura para ver rápido. Anexar e mudar status é na
// verificação de antecedentes da inscrição (um lugar só); daqui é o link.
export function AntecedentesCard({ checks, verificacaoHref, approved }: {
  checks: AntecedenteCheck[]
  verificacaoHref: string
  approved: boolean
}) {
  const missing = missingCertidoes(checks)
  const concern = checks.some(c => c.status === 'reprovado' || c.flagged_concern)
  const withDoc = sortChecks(checks.filter(c => c.document_path))

  return (
    <section id="antecedentes" className="scroll-mt-20 rounded-xl border border-gray-200 bg-white p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900">Antecedentes</h2>
        <Link href={verificacaoHref} className="text-xs font-medium text-brand-700 hover:underline">
          Abrir verificação de antecedentes →
        </Link>
      </div>

      {checks.length === 0 && (
        <div className="mb-3 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">Pendência: atestado de bons antecedentes</p>
            <p className="text-xs">Nenhuma verificação de antecedentes foi registrada para esta pessoa.</p>
            <Link href={verificacaoHref} className="mt-1.5 inline-flex min-h-[32px] items-center rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700">
              Registrar verificação
            </Link>
          </div>
        </div>
      )}

      {missing.length > 0 && (
        <div className="mb-3 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">Pendência: atestado de bons antecedentes</p>
            <p className="text-xs">
              Falta tirar ou anexar: {missing.map(c => `${checkTypeShortLabel(c.check_type)}${c.country ? ` (${c.country})` : ''}`).join(', ')}.
              {approved && ' A pessoa foi aprovada com essa pendência.'}
            </p>
            <Link href={verificacaoHref} className="mt-1.5 inline-flex min-h-[32px] items-center rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700">
              Anexar certidão
            </Link>
          </div>
        </div>
      )}

      {concern && (
        <div className="mb-3 flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          <ShieldAlert className="size-4 shrink-0" aria-hidden />
          <p>Há verificação reprovada ou marcada como preocupante. Veja os detalhes na verificação de antecedentes.</p>
        </div>
      )}

      {withDoc.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {withDoc.map(c => {
            const label = `${checkTypeShortLabel(c.check_type)}${c.country ? ` — ${c.country}` : ''}`
            return (
              <li key={c.id} className="flex items-start gap-3">
                <DocumentPreview label={label} mime={c.document_mime} url={c.document_url} thumbUrl={c.document_thumb_url} fileName={c.document_name} />
                <div className="min-w-0 text-xs">
                  <p className="font-medium text-gray-800">{label}</p>
                  <p className="text-gray-500">{STATUS_LABEL[c.status] ?? c.status}{c.expires_at ? ` · válida até ${fmtDate(c.expires_at)}` : ''}</p>
                  {c.document_size ? <p className="text-gray-500">{formatFileSize(c.document_size)}</p> : null}
                  {c.check_type === 'pf_federal' && c.document_code && (
                    <div className="mt-1.5 flex flex-wrap items-end gap-x-3 gap-y-1">
                      <CopyField label="Nº da certidão" display={c.document_code} />
                      <a href="https://servicos.pf.gov.br/epol-sinic-publico/validar-cac/" target="_blank" rel="noopener noreferrer"
                        className="text-xs text-blue-700 hover:underline">Validar na PF</a>
                    </div>
                  )}
                  <p className="mt-1 text-gray-500">Clique na miniatura para ampliar.</p>
                </div>
              </li>
            )
          })}
        </ul>
      ) : checks.length > 0 && (
        <p className="text-sm text-gray-500">Nenhuma certidão anexada ainda.</p>
      )}
    </section>
  )
}
