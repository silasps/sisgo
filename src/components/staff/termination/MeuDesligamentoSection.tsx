'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { TerminationRequest } from '@/lib/staff/termination'
import { cancelarDesligamento } from '@/lib/staff/terminationActions'
import { TerminationForm } from './TerminationForm'
import { TerminationSummary } from './TerminationSummary'

// "Encerrar meu serviço na base" em Minha conta. Mostra o andamento quando
// já há pedido; se o líder iniciou, pede o formulário.
export function MeuDesligamentoSection({ orgId, slug, request }: { orgId: string; slug: string; request: TerminationRequest | null }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)

  if (request?.status === 'aguardando_formulario') {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-5">
        <h2 className="font-semibold text-amber-900">Formulário de {request.kindLabel.toLowerCase()}</h2>
        <p className="mt-1 text-sm text-amber-800">
          Sua liderança iniciou o seu {request.kindLabel.toLowerCase()}{request.leaderNotes ? <>: &ldquo;{request.leaderNotes}&rdquo;</> : '.'} Preencha o formulário abaixo para seguir.
        </p>
        <div className="mt-4 rounded-xl bg-white p-4">
          <TerminationForm orgId={orgId} slug={slug} fixedKind={request.kind} defaultEndsOn={request.leaveEndsOn} defaultKeepRoom={request.keepRoom} />
        </div>
      </section>
    )
  }

  if (request) {
    return (
      <section className="rounded-xl border border-gray-200 bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-gray-900">Pedido de {request.kindLabel.toLowerCase()}</h2>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{request.statusLabel}</span>
        </div>
        <p className="mb-3 mt-1 text-xs text-gray-500">
          {request.status === 'aguardando_lider'
            ? 'Seu líder vai conversar com você e dar o OK. Depois, o DH conclui.'
            : 'Seu líder já deu o OK. Falta o DH concluir.'}
        </p>
        <TerminationSummary req={request} />
        {request.status === 'aguardando_lider' && request.origin === 'obreiro' && (
          <ConfirmDialog variant="warning" message={`Cancelar o seu pedido de ${request.kindLabel.toLowerCase()}?`} confirmLabel="Cancelar pedido"
            onConfirm={async () => {
              const res = await cancelarDesligamento(orgId, slug, request.id, 'Cancelado pelo próprio obreiro')
              if ('error' in res) toast.error(res.error); else { toast.success('Pedido cancelado.'); router.refresh() }
            }}>
            <button type="button" className="mt-4 text-sm font-medium text-gray-500 underline hover:text-gray-700">
              Cancelar pedido
            </button>
          </ConfirmDialog>
        )}
      </section>
    )
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5">
      <h2 className="font-semibold text-gray-900">Sair ou se afastar da base</h2>
      <p className="mt-1 text-sm text-gray-500">
        Se você vai sair — de vez, por um tempo (desligamento temporário) ou só se afastar continuando ligado —, envie o pedido.
        Seu líder conversa com você e dá o OK; depois o DH conclui.
      </p>
      {open ? (
        <div className="mt-4"><TerminationForm orgId={orgId} slug={slug} onDone={() => setOpen(false)} /></div>
      ) : (
        <button type="button" onClick={() => setOpen(true)}
          className="mt-3 rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50">
          Solicitar desligamento ou afastamento
        </button>
      )}
    </section>
  )
}
