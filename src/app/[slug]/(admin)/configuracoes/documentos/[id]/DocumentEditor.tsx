'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, FileUp, Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { DocumentBody } from '@/components/org-documents/DocumentBody'
import { getOrgDocDict } from '@/lib/i18n/orgDocuments'
import { CONFIRM_MARK, getDocKind, SIDE_LABELS, type DocFormat, type DocSection, type SectionSide } from '@/lib/org-documents/catalog'
import { anexarPdf, prepararEnvioPdf, publicarDocumento, salvarRascunho, type DraftInput } from '../actions'

const field = 'w-full rounded-lg border border-gray-200 px-3 py-2 text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-400 sm:text-sm'
const iconBtn = 'inline-flex size-9 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-40'
let nextKey = 0
type Row = DocSection & { key: number }
const toRow = (s: DocSection): Row => ({ ...s, key: nextKey++ })

export function DocumentEditor({ slug, documentId, kind, version, hasPublished, initial, fileName, fileUrl }: {
  slug: string; documentId: string; kind: string; version: number; hasPublished: boolean
  initial: DraftInput; fileName: string | null; fileUrl: string | null
}) {
  const router = useRouter()
  const topics = getDocKind(kind).topics
  const [title, setTitle] = useState(initial.title)
  const [format, setFormat] = useState<DocFormat>(initial.format)
  const [sections, setSections] = useState<Row[]>(() => initial.sections.map(toRow))
  const [declarations, setDeclarations] = useState(initial.declarations.join('\n'))
  const [preview, setPreview] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [resign, setResign] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'save' | 'publish' | 'upload' | null>(null)
  const [, startTransition] = useTransition()
  const fileRef = useRef<HTMLInputElement>(null)

  const payload = (): DraftInput => ({
    title, format, sections: sections.map(({ title, body, side }) => ({ title, body, side })),
    declarations: declarations.split('\n').map(l => l.trim()).filter(Boolean),
  })
  const patch = (key: number, p: Partial<DocSection>) => setSections(prev => prev.map(s => s.key === key ? { ...s, ...p } : s))
  function move(i: number, by: number) {
    setSections(prev => {
      const next = [...prev]
      const [row] = next.splice(i, 1)
      next.splice(i + by, 0, row)
      return next
    })
  }
  function run(kindOf: 'save' | 'publish' | 'upload', fn: () => Promise<{ ok: true } | { error: string }>, done: string) {
    setError('')
    setBusy(kindOf)
    startTransition(async () => {
      const res = await fn().catch(() => ({ error: 'Não deu certo. Confira a internet e tente de novo.' }))
      setBusy(null)
      setConfirming(false)
      if ('error' in res) { setError(res.error); return }
      toast.success(done)
      router.refresh()
    })
  }
  function upload(file: File) {
    if (file.type !== 'application/pdf' || file.size > 10 * 1024 * 1024) { setError('O arquivo precisa ser um PDF de até 10 MB.'); return }
    run('upload', async () => {
      const saved = await salvarRascunho(slug, documentId, payload())
      if ('error' in saved) return saved
      const target = await prepararEnvioPdf(slug, documentId)
      if ('error' in target) return target
      const res = await fetch(target.url, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: file })
      if (!res.ok) return { error: 'Não foi possível enviar o PDF. Tente de novo.' }
      return anexarPdf(slug, documentId, target.path, file.name)
    }, 'PDF enviado')
  }

  const toConfirm = sections.filter(s => `${s.title}\n${s.body}`.toLowerCase().includes(CONFIRM_MARK)).length

  return (
    <section className="space-y-5 rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900">Rascunho (versão {version})</h2>
        {format === 'secoes' && (
          <button type="button" onClick={() => setPreview(p => !p)} className="min-h-[32px] text-sm font-medium text-brand-700 hover:underline">{preview ? 'Voltar a editar' : 'Pré-visualizar'}</button>
        )}
      </div>

      {preview && format === 'secoes' ? (
        <div className="rounded-xl border border-gray-200 p-4 sm:p-5">
          <h3 className="mb-4 text-lg font-bold text-gray-900">{title}</h3>
          <DocumentBody sections={sections.filter(s => s.title || s.body)} d={getOrgDocDict('pt')} />
        </div>
      ) : (
        <>
          <label className="block text-sm font-medium text-gray-700">Nome do documento
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={160} className={`mt-1 ${field}`} />
          </label>
          <fieldset className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-gray-800">
            <legend className="mb-1 font-medium text-gray-700">Conteúdo</legend>
            {([['secoes', 'Escrever por seções'], ['pdf', 'Enviar PDF']] as const).map(([v, label]) => (
              <label key={v} className="flex min-h-[32px] cursor-pointer items-center gap-2">
                <input type="radio" checked={format === v} onChange={() => setFormat(v)} className="size-4 accent-brand-500" /> {label}
              </label>
            ))}
          </fieldset>

          {format === 'pdf' ? (
            <div className="rounded-xl border border-dashed border-gray-300 p-4 text-sm">
              {fileName && <p className="mb-3 text-gray-700">Arquivo atual: {fileUrl ? <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">{fileName}</a> : fileName}</p>}
              <input ref={fileRef} type="file" accept="application/pdf" className="hidden" aria-label="Arquivo PDF"
                onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
              <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy} className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-gray-200 px-4 font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60">
                {busy === 'upload' ? <><Loader2 className="size-4 animate-spin" aria-hidden /> Enviando…</> : <><FileUp className="size-4" aria-hidden /> {fileName ? 'Trocar PDF' : 'Escolher PDF'}</>}
              </button>
              <p className="mt-2 text-xs text-gray-500">Até 10 MB. A pessoa lê todas as páginas antes de assinar.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-gray-500">Linha em branco separa parágrafos. Comece a linha com &ldquo;- &rdquo; para fazer uma lista. Escreva {CONFIRM_MARK} no que ainda falta decidir: o documento não é publicado enquanto isso estiver no texto.</p>
              {sections.map((s, i) => (
                <div key={s.key} className="space-y-2 rounded-xl border border-gray-200 p-4">
                  <div className="flex items-center gap-1">
                    <input value={s.title} onChange={e => patch(s.key, { title: e.target.value })} placeholder="Título da seção" aria-label={`Título da seção ${i + 1}`} className={`${field} font-semibold`} />
                    <button type="button" aria-label="Subir seção" disabled={i === 0} onClick={() => move(i, -1)} className={iconBtn}><ArrowUp className="size-4" /></button>
                    <button type="button" aria-label="Descer seção" disabled={i === sections.length - 1} onClick={() => move(i, 1)} className={iconBtn}><ArrowDown className="size-4" /></button>
                    <button type="button" aria-label="Remover seção" onClick={() => {
                      setSections(prev => prev.filter(x => x.key !== s.key))
                      if (s.body.trim()) toast('Seção removida', { action: { label: 'Desfazer', onClick: () => setSections(prev => { const n = [...prev]; n.splice(i, 0, s); return n }) } })
                    }} className={iconBtn}><Trash2 className="size-4" /></button>
                  </div>
                  <textarea value={s.body} onChange={e => patch(s.key, { body: e.target.value })} rows={Math.min(16, Math.max(4, Math.ceil(s.body.length / 80) + s.body.split('\n').length))}
                    placeholder={topics.find(t => t.title === s.title)?.hint ?? 'Escreva em frases curtas.'} aria-label={`Texto da seção ${i + 1}`} className={`${field} resize-y`} />
                  <label className="flex flex-wrap items-center gap-2 text-xs text-gray-600">De quem é o compromisso?
                    <select value={s.side} onChange={e => patch(s.key, { side: e.target.value as SectionSide })} className="min-h-[32px] rounded-lg border border-gray-200 px-2 text-xs text-gray-800">
                      {Object.entries(SIDE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                </div>
              ))}
              <button type="button" onClick={() => setSections(p => [...p, toRow({ title: '', body: '', side: 'ambos' })])} className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-dashed border-gray-300 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50">
                <Plus className="size-4" aria-hidden /> Adicionar seção
              </button>
            </div>
          )}

          <label className="block text-sm font-medium text-gray-700">O que a pessoa declara ao assinar
            <span className="block text-xs font-normal text-gray-500">Uma frase por linha. Cada uma vira uma caixa para marcar.</span>
            <textarea value={declarations} onChange={e => setDeclarations(e.target.value)} rows={5} className={`mt-1 ${field} resize-y`} />
          </label>
        </>
      )}

      {toConfirm > 0 && format === 'secoes' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{toConfirm === 1 ? '1 seção tem' : `${toConfirm} seções têm`} trechos {CONFIRM_MARK}. Complete antes de publicar.</p>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={!!busy} onClick={() => { setError(''); setConfirming(true) }} className="min-h-[44px] rounded-lg bg-brand-500 px-5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
          {busy === 'publish' ? 'Publicando…' : 'Publicar'}
        </button>
        <button type="button" disabled={!!busy} onClick={() => run('save', () => salvarRascunho(slug, documentId, payload()), 'Rascunho salvo')} className="min-h-[44px] rounded-lg border border-gray-200 px-5 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60">
          {busy === 'save' ? 'Salvando…' : 'Salvar rascunho'}
        </button>
      </div>

      <ConfirmModal open={confirming} variant="warning" title="Publicar documento" confirmLabel="Publicar" loadingLabel="Publicando…" loading={busy === 'publish'}
        message={hasPublished ? 'Esta versão substitui a atual e não poderá ser alterada depois.' : 'As pessoas escolhidas passam a ver este documento agora. Depois de publicado, o texto só muda criando uma nova versão.'}
        onCancel={() => setConfirming(false)}
        onConfirm={() => run('publish', () => publicarDocumento(slug, documentId, payload(), resign), 'Documento publicado')}>
        {hasPublished && (
          <div className="space-y-2 text-sm text-gray-800">
            <label className="flex cursor-pointer items-start gap-2"><input type="radio" checked={resign} onChange={() => setResign(true)} className="mt-0.5 size-4 accent-brand-500" /> Todos precisam assinar de novo</label>
            <label className="flex cursor-pointer items-start gap-2"><input type="radio" checked={!resign} onChange={() => setResign(false)} className="mt-0.5 size-4 accent-brand-500" /> Quem já assinou não precisa (só correção de texto)</label>
          </div>
        )}
      </ConfirmModal>
    </section>
  )
}
