'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { AUDIENCES, AUDIENCE_LABELS, type DocAudience } from '@/lib/org-documents/catalog'
import { salvarPublico } from '../actions'

export function PublicoForm({ slug, documentId, audience, requiresSignature, summary, published }: {
  slug: string; documentId: string; audience: DocAudience[]; requiresSignature: boolean; summary: string; published: boolean
}) {
  const [who, setWho] = useState<string[]>(audience)
  const [mustSign, setMustSign] = useState(requiresSignature)
  const [text, setText] = useState(summary)
  const [error, setError] = useState('')
  const [isPending, startTransition] = useTransition()

  function save() {
    setError('')
    startTransition(async () => {
      const res = await salvarPublico(slug, documentId, { audience: who, requiresSignature: mustSign, summary: text }).catch(() => ({ error: 'Não foi possível salvar. Tente de novo.' }))
      if ('error' in res) setError(res.error)
      else toast.success('Salvo')
    })
  }

  return (
    <section className="space-y-4 rounded-xl border border-gray-200 bg-white p-5">
      <div>
        <h2 className="font-semibold text-gray-900">Quem lê e assina</h2>
        {published && <p className="mt-0.5 text-sm text-gray-500">Vale assim que você salvar.</p>}
      </div>
      <div className="space-y-2">
        {AUDIENCES.map(a => (
          <label key={a} className="flex min-h-[32px] cursor-pointer items-center gap-3 text-sm text-gray-800">
            <input type="checkbox" checked={who.includes(a)} onChange={e => setWho(p => e.target.checked ? [...p, a] : p.filter(x => x !== a))} className="size-4 accent-brand-500" />
            {AUDIENCE_LABELS[a]}
          </label>
        ))}
      </div>
      <label className="flex cursor-pointer items-start gap-3 border-t border-gray-100 pt-4 text-sm text-gray-800">
        <input type="checkbox" checked={mustSign} onChange={e => setMustSign(e.target.checked)} className="mt-0.5 size-4 accent-brand-500" />
        <span>Exige assinatura<span className="block text-xs text-gray-500">Desmarcado, o documento fica só para consulta em &ldquo;Meus documentos&rdquo;.</span></span>
      </label>
      <label className="block text-sm font-medium text-gray-700">Resumo em uma linha (opcional)
        <input value={text} onChange={e => setText(e.target.value)} maxLength={300} className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
      </label>
      {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
      <button type="button" onClick={save} disabled={isPending} className="min-h-[40px] rounded-lg border border-gray-200 px-4 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60">
        {isPending ? 'Salvando…' : 'Salvar quem assina'}
      </button>
    </section>
  )
}
