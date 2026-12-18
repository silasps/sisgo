'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import type { TerminationRequest } from '@/lib/staff/termination'
import { aprovarDesligamentoLider, cancelarDesligamento, iniciarDesligamentoLider } from '@/lib/staff/terminationActions'
import { TerminationSummary } from './TerminationSummary'
import { LeaveKindFields, defaultKindValue, appendKind } from './LeaveKindFields'
import { TerminationFormLinkBox } from './TerminationFormLinkBox'

type Dialog =
  | { kind: 'ok'; req: TerminationRequest }
  | { kind: 'cancel'; req: TerminationRequest }
  | { kind: 'start' }
  | null

// "Desligamentos em andamento" no Quadro de Obreiros (escola e ministério):
// o líder dá o OK no pedido do obreiro (depois de conversar com ele), cancela,
// ou inicia o desligamento de alguém da unidade. Quem conclui é o DH.
export function UnitTerminationsCard({ orgId, slug, requests, people }: {
  orgId: string
  slug: string
  requests: TerminationRequest[]
  people: { personId: string; name: string }[]
}) {
  const router = useRouter()
  const [dialog, setDialog] = useState<Dialog>(null)
  const [text, setText] = useState('')
  const [personId, setPersonId] = useState('')
  const [kindValue, setKindValue] = useState(() => defaultKindValue())
  const [pending, start] = useTransition()
  const busyIds = new Set(requests.map(r => r.personId))

  function close() { setDialog(null); setText(''); setPersonId(''); setKindValue(defaultKindValue()) }

  function confirm() {
    if (!dialog) return
    start(async () => {
      const res = dialog.kind === 'ok'
        ? await aprovarDesligamentoLider(orgId, slug, dialog.req.id, text)
        : dialog.kind === 'cancel'
        ? await cancelarDesligamento(orgId, slug, dialog.req.id, text)
        : await iniciarDesligamentoLider(orgId, slug, personId, text, (() => { const fd = new FormData(); appendKind(fd, kindValue); return fd })())
      if ('error' in res) { toast.error(res.error); return }
      toast.success(dialog.kind === 'ok' ? 'OK dado — o pedido foi para o DH.' : dialog.kind === 'cancel' ? 'Processo cancelado.' : 'Processo iniciado — mande o link do formulário para o obreiro.')
      close()
      router.refresh()
    })
  }

  return (
    <div className="rounded-xl border border-red-100 bg-white p-5">
      <div className="mb-1 flex items-start justify-between gap-3">
        <h2 className="text-sm font-semibold text-red-800">
          Desligamentos e afastamentos em andamento
          <span className="ml-2 rounded-full bg-red-50 px-1.5 py-0.5 text-xs text-red-700">{requests.length}</span>
        </h2>
        <button type="button" onClick={() => setDialog({ kind: 'start' })} className="shrink-0 whitespace-nowrap text-xs font-semibold text-red-700 hover:underline">
          Iniciar
        </button>
      </div>
      <p className="mb-3 text-xs text-gray-400">
        Quando um obreiro pede para sair ou se afastar, converse com ele e dê o OK aqui. Depois o DH conclui.
      </p>
      {requests.length === 0 ? (
        <p className="text-xs text-gray-400">Nenhum processo em andamento.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {requests.map(r => (
            <li key={r.id} className="py-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="text-sm font-medium text-gray-900">{r.personName}</p>
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">{r.statusLabel}</span>
                <span className="ml-auto text-xs text-gray-400">{r.daysOpen === 0 ? 'hoje' : r.daysOpen === 1 ? 'há 1 dia' : `há ${r.daysOpen} dias`}</span>
              </div>
              <div className="mt-2"><TerminationSummary req={r} /></div>
              {r.status === 'aguardando_formulario' && (
                <div className="mt-2"><TerminationFormLinkBox orgId={orgId} slug={slug} req={r} /></div>
              )}
              <div className="mt-2 flex gap-2">
                {r.status === 'aguardando_lider' && (
                  <button type="button" onClick={() => setDialog({ kind: 'ok', req: r })}
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700">Dar OK</button>
                )}
                <button type="button" onClick={() => setDialog({ kind: 'cancel', req: r })}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50">Cancelar</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal open={!!dialog} onClose={close}
        title={dialog?.kind === 'ok' ? `Dar OK — ${dialog.req.kindLabel.toLowerCase()}` : dialog?.kind === 'cancel' ? 'Cancelar processo' : 'Iniciar desligamento ou afastamento'}
        subtitle={dialog && dialog.kind !== 'start' ? dialog.req.personName : undefined}>
        <div className="space-y-3 p-5">
          {dialog?.kind === 'start' && (
            <>
              <p className="text-sm text-gray-600">Depois de iniciar, mande o link do formulário para o obreiro (ele também recebe o aviso em Minha conta). Quando ele enviar, o pedido vai direto para o DH.</p>
              <select value={personId} onChange={e => setPersonId(e.target.value)} className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm">
                <option value="">Quem?</option>
                {people.filter(p => !busyIds.has(p.personId)).map(p => <option key={p.personId} value={p.personId}>{p.name}</option>)}
              </select>
              <LeaveKindFields value={kindValue} onChange={setKindValue} />
            </>
          )}
          <textarea value={text} onChange={e => setText(e.target.value)} rows={3}
            placeholder={dialog?.kind === 'ok' ? 'Como foi a conversa com o obreiro? (o DH vai ver)' : dialog?.kind === 'cancel' ? 'Motivo do cancelamento (opcional)' : 'Motivo — o obreiro e o DH vão ver'}
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-200" />
          <button type="button" onClick={confirm}
            disabled={pending || (dialog?.kind !== 'cancel' && !text.trim()) || (dialog?.kind === 'start' && !personId)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
            {pending && <Loader2 className="size-4 animate-spin" />}
            {pending ? 'Salvando…' : dialog?.kind === 'ok' ? 'Dar OK e enviar ao DH' : dialog?.kind === 'cancel' ? 'Cancelar processo' : 'Iniciar'}
          </button>
        </div>
      </Modal>
    </div>
  )
}
