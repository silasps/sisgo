'use client'

import { useState, useTransition } from 'react'
import type { StaffReferenceType } from '@/lib/staff/referenceContact'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { desfazerPularReferencia, pularReferencia } from './actions'

type Props = {
  tipo: StaffReferenceType
  staffApplicationId: string
  organizationId: string
  slug: string
  status: 'enviado' | 'pendente'
  skipReason: string | null
  skippedByName: string | null
  skippedAt: string | null
  readOnly: boolean
  /** DH, com a inscrição ainda em andamento. */
  canUndo: boolean
}

const EXEMPLO: Record<StaffReferenceType, string> = {
  pastor: 'candidato sem igreja vinculada, pastor inalcançável...',
  amigo: 'formulário enviado antes de a recomendação do amigo ser obrigatória...',
}

// Etapa de recomendação (pastor ou amigo) que avança sem resposta, com motivo.
export function PularReferencia({ tipo, staffApplicationId, organizationId, slug, status, skipReason, skippedByName, skippedAt, readOnly, canUndo }: Props) {
  const [open, setOpen] = useState(false)
  const [confirmUndo, setConfirmUndo] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [isPending, startTransition] = useTransition()
  const [localSkipReason, setLocalSkipReason] = useState(skipReason)

  if (status === 'enviado') return null

  if (localSkipReason) {
    return (
      <div className="mt-2 text-xs bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
        <p className="font-semibold text-amber-800">Etapa pulada pelo DH{skippedByName ? ` — ${skippedByName}` : ''}</p>
        {skippedAt && <p className="text-amber-600">{new Date(skippedAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}</p>}
        <p className="text-amber-700 mt-1 whitespace-pre-wrap">{localSkipReason}</p>
        {canUndo && (
          <button type="button" onClick={() => { setError(''); setConfirmUndo(true) }}
            className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-800 hover:bg-amber-100 sm:min-h-8">
            Desfazer
          </button>
        )}
        <ConfirmModal
          open={confirmUndo}
          title="Desfazer etapa pulada?"
          message={`A recomendação do ${tipo} volta a ficar pendente, e a justificativa registrada é apagada.`}
          confirmLabel="Desfazer" loadingLabel="Desfazendo…" variant="warning" loading={isPending}
          onCancel={() => setConfirmUndo(false)}
          onConfirm={() => startTransition(async () => {
            setError('')
            try {
              await desfazerPularReferencia({ tipo, staffApplicationId, organizationId, slug })
              setLocalSkipReason(null)
              setReason('')
              setConfirmUndo(false)
            } catch {
              setError('Não foi possível desfazer. Atualize a página e tente de novo.')
            }
          })}
        >
          {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
        </ConfirmModal>
      </div>
    )
  }

  if (readOnly) return null

  return (
    <div className="mt-2">
      {open ? (
        <div className="space-y-2">
          <textarea
            value={reason} onChange={e => setReason(e.target.value)}
            aria-label="Justificativa"
            placeholder={`Justificativa obrigatória (ex.: ${EXEMPLO[tipo]})`}
            rows={3}
            className="w-full rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-700"
          />
          <div className="flex gap-2">
            <button
              type="button" disabled={isPending || !reason.trim()}
              onClick={() => startTransition(async () => {
                setError('')
                try {
                  await pularReferencia({ tipo, staffApplicationId, organizationId, slug, reason })
                  setLocalSkipReason(reason)
                  setOpen(false)
                } catch {
                  setError('Não foi possível salvar. Atualize a página e tente de novo.')
                }
              })}
              className="text-xs px-3 py-1.5 rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {isPending ? 'Salvando…' : 'Pular etapa'}
            </button>
            <button type="button" disabled={isPending} onClick={() => setOpen(false)} className="text-xs px-3 py-1.5 rounded-lg text-gray-500 hover:bg-gray-50">
              Cancelar
            </button>
          </div>
          {error && <p role="alert" className="text-xs font-medium text-red-700">{error}</p>}
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="text-xs text-amber-700 hover:text-amber-900 underline">
          Pular com justificativa
        </button>
      )}
    </div>
  )
}
