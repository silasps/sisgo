'use client'

import { useState, useTransition } from 'react'
import { gerarLinkReferenciaObreiro } from '@/app/[slug]/formulario-obreiro/[token]/actions'

// Amigo pendente trava a etapa: daqui mesmo dá para pegar o link e cobrar a
// resposta. Enquanto não respondido, a action devolve sempre o mesmo link.
export function CopiarLinkAmigoButton({ slug, applicationId }: { slug: string; applicationId: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function copiar() {
    startTransition(async () => {
      setError(null)
      setCopied(false)
      try {
        const result = await gerarLinkReferenciaObreiro(slug, applicationId, 'amigo')
        if (!('url' in result) || !result.url) {
          setError(result.error ?? 'Não foi possível gerar o link.')
          return
        }
        setUrl(result.url)
        // Sem permissão de área de transferência, o link fica visível abaixo.
        await navigator.clipboard.writeText(result.url).then(() => setCopied(true), () => {})
      } catch {
        setError('Não foi possível gerar o link. Tente de novo.')
      }
    })
  }

  return (
    <div className="mt-2 space-y-1.5">
      <p className="text-xs text-gray-500">Envie o link ao candidato, para repassar ao amigo, ou direto ao amigo.</p>
      <button type="button" onClick={copiar} disabled={isPending}
        className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">
        {isPending ? 'Gerando…' : copied ? 'Link copiado ✓' : 'Copiar link do amigo'}
      </button>
      {url && (
        <input readOnly value={url} aria-label="Link da recomendação do amigo" onFocus={e => e.target.select()}
          className="block w-full rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-xs text-gray-600" />
      )}
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  )
}
