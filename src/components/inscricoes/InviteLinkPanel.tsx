'use client'

import { use, useEffect, useState } from 'react'
import { AlertTriangle, Copy, Link as LinkIcon, Loader2, MessageCircle, RefreshCw } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { InviteLinkInfo } from '@/lib/staff/inviteLinks'

export type InviteLinkAction = (destination: string, regenerate: boolean) => Promise<InviteLinkInfo>
/** Links que já existem, por destino ("ministry:id"), buscados pela página sem travar o carregamento. */
export type InviteLinksPreload = Promise<Record<string, InviteLinkInfo>>
type Option = { id: string; name: string }

const NO_LINKS: Record<string, InviteLinkInfo> = {}

/** Caixa de "carregando/gerando" — também é o fallback do Suspense em volta do painel. */
export function InviteLinkLoading({ text = 'Carregando link…' }: { text?: string }) {
  return (
    <div role="status" className="flex items-center gap-2.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-4 text-sm font-medium text-violet-700">
      <Loader2 className="size-4 shrink-0 animate-spin" /> {text}
    </div>
  )
}

const INPUT = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400'

/**
 * Link fixo de inscrição de obreiro da unidade (lib/staff/inviteLinks): quem
 * abrir se candidata pra ela e preenche o formulário definitivo sozinho. Com
 * destino fixo (Quadro de Obreiros, líder de uma unidade só) já aparece; sem,
 * a pessoa escolhe a unidade primeiro.
 *
 * Link que já existe vem pronto de `preload` (ou de `known`, o que foi gerado
 * nesta tela) e aparece na hora; só vai ao servidor quando a unidade ainda
 * não tem link — aí gera um, com aviso de "Gerando link…".
 */
export function InviteLinkPanel({ action, preload, known = NO_LINKS, onLink, fixedDestination, ministries = [], schools = [] }: {
  action: InviteLinkAction
  preload?: InviteLinksPreload
  known?: Record<string, InviteLinkInfo>
  onLink?: (destination: string, info: InviteLinkInfo) => void
  fixedDestination?: { type: 'ministry' | 'school'; id: string; label: string }
  ministries?: Option[]
  schools?: Option[]
}) {
  const preloaded = preload ? use(preload) : NO_LINKS
  const [destination, setDestination] = useState(fixedDestination ? `${fixedDestination.type}:${fixedDestination.id}` : '')
  const [generated, setGenerated] = useState<Record<string, InviteLinkInfo>>({})
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const info = destination ? (generated[destination] ?? known[destination] ?? preloaded[destination] ?? null) : null
  const hasLink = !!info?.url

  useEffect(() => {
    setError(null)
    if (!destination || hasLink) return
    // Resposta de uma escolha anterior (ou da 2ª execução do efeito em dev) é ignorada.
    let stale = false
    action(destination, false).then(res => {
      if (stale) return
      if (res.url) {
        setGenerated(g => ({ ...g, [destination]: res }))
        onLink?.(destination, res)
      } else {
        setError(res.error ?? 'Não foi possível gerar o link.')
      }
    })
    return () => { stale = true }
  }, [destination, hasLink, action, onLink])

  async function copy() {
    if (!info?.url) return
    try {
      await navigator.clipboard.writeText(info.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt('Copie o link:', info.url)
    }
  }

  async function regenerate() {
    const res = await action(destination, true)
    if (!res.url) throw new Error(res.error ?? 'Não foi possível gerar o link.')
    setGenerated(g => ({ ...g, [destination]: res }))
    onLink?.(destination, res)
  }

  const [destType, destId] = destination.split(':')
  const label = info?.unitLabel ?? fixedDestination?.label
    ?? (destType === 'school' ? schools : ministries).find(o => o.id === destId)?.name ?? ''
  const shareText = info?.url
    ? encodeURIComponent(`Olá! Para se inscrever para servir em ${label}, é só preencher o formulário: ${info.url}`)
    : ''

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">
        Um link só para mandar a quem quiser. Quem abrir se inscreve para servir
        {label ? <> em <span className="font-semibold text-gray-800">{label}</span></> : ' na unidade escolhida'} e
        já preenche o formulário completo, sem pré-inscrição.
      </p>

      {!fixedDestination && (
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Ministério ou escola</label>
          <select value={destination} onChange={e => setDestination(e.target.value)} className={INPUT}>
            <option value="">Escolha…</option>
            {ministries.length > 0 && (
              <optgroup label="Ministérios">
                {ministries.map(m => <option key={m.id} value={`ministry:${m.id}`}>{m.name}</option>)}
              </optgroup>
            )}
            {schools.length > 0 && (
              <optgroup label="Escolas">
                {schools.map(s => <option key={s.id} value={`school:${s.id}`}>{s.name}</option>)}
              </optgroup>
            )}
          </select>
        </div>
      )}

      {destination && !hasLink && !error && <InviteLinkLoading text="Gerando link…" />}

      {error && (
        <p className="text-xs text-red-600"><AlertTriangle className="size-3.5 inline -mt-0.5" /> {error}</p>
      )}

      {info?.url && (
        <div className="space-y-3">
          <div className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-500">Link ativo</p>
            <div className="mt-0.5 flex items-center gap-2">
              <LinkIcon className="size-3.5 shrink-0 text-violet-500" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-violet-900">{info.url}</span>
            </div>
            {info.createdAt && (
              <p className="mt-1 text-xs text-violet-700/80">
                Gerado em {new Date(info.createdAt).toLocaleString('pt-BR', {
                  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo',
                }).replace(', ', ' às ')}
                {info.createdByName && <> por {info.createdByName}</>}
                {' · '}{info.uses === 1 ? '1 inscrição' : `${info.uses ?? 0} inscrições`} por ele
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={copy}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-700">
              <Copy className="size-4" /> {copied ? 'Copiado!' : 'Copiar link'}
            </button>
            <a href={`https://wa.me/?text=${shareText}`} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-green-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-green-600">
              <MessageCircle className="size-4" /> WhatsApp
            </a>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2">
            <p className="text-xs text-gray-500">Link vazou ou quer parar de receber por ele? Gere outro — este deixa de funcionar.</p>
            <ConfirmDialog
              title="Gerar um novo link?"
              message="O link atual para de funcionar na hora. Quem já começou a inscrição por ele continua normalmente."
              confirmLabel="Gerar novo link"
              variant="warning"
              onConfirm={regenerate}
            >
              <button type="button"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                <RefreshCw className="size-3.5" /> Gerar novo link
              </button>
            </ConfirmDialog>
          </div>

          <p className="text-[11px] text-gray-400">
            As inscrições aparecem em Inscrições e no Quadro de Obreiros, e seguem as mesmas etapas (recomendação do
            pastor, verificações do DH e aprovação).
          </p>
        </div>
      )}
    </div>
  )
}
