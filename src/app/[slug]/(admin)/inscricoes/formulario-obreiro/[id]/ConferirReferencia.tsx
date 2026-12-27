'use client'

import { useState, useTransition } from 'react'
import { Check, CheckCircle2 } from 'lucide-react'
import { conferirReferencia } from './actions'

// OK do DH na resposta do pastor/amigo — sem ele a etapa não conclui.
export function ConferirReferencia({ staffApplicationId, organizationId, slug, tipo, reviewedAt, reviewedByName, notes, hasAlert, canReview }: {
  staffApplicationId: string
  organizationId: string
  slug: string
  tipo: 'pastor' | 'amigo'
  reviewedAt: string | null
  reviewedByName: string | null
  notes: string | null
  /** Alerta de conduta com menores: a consideração vira obrigatória. */
  hasAlert: boolean
  canReview: boolean
}) {
  const [text, setText] = useState(notes ?? '')
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<'ok' | 'desfazer' | null>(null)
  const [isPending, startTransition] = useTransition()

  function salvar(reviewed: boolean) {
    setPendingAction(reviewed ? 'ok' : 'desfazer')
    startTransition(async () => {
      setError(null)
      try {
        const result = await conferirReferencia({ staffApplicationId, organizationId, slug, tipo, reviewed, notes: text })
        if ('error' in result) setError(result.error)
        else setEditing(false)
      } catch {
        setError('Não foi possível salvar. Tente de novo.')
      }
    })
  }

  if (reviewedAt && !editing) {
    return (
      <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
        <p className="flex items-center gap-1.5 font-semibold">
          <CheckCircle2 className="size-4 shrink-0" />
          Conferida pelo DH{reviewedByName ? ` (${reviewedByName})` : ''} em{' '}
          {new Date(reviewedAt).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
        </p>
        {notes && <p className="mt-1.5 whitespace-pre-wrap text-sm text-gray-800">{notes}</p>}
        {canReview && (
          <div className="mt-1 flex gap-4">
            <button type="button" onClick={() => setEditing(true)} disabled={isPending} className="py-1 font-medium underline">
              {notes ? 'Editar consideração' : 'Adicionar consideração'}
            </button>
            <button type="button" onClick={() => salvar(false)} disabled={isPending} className="py-1 font-medium underline disabled:opacity-50">
              {isPending ? 'Desfazendo…' : 'Desfazer o OK'}
            </button>
          </div>
        )}
        {error && <p className="mt-1 text-red-700">{error}</p>}
      </div>
    )
  }

  if (!canReview) {
    return <p className="mt-3 text-xs text-amber-800">Respondida. Falta a conferência do DH.</p>
  }

  const fieldId = `consideracao-${tipo}`
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
      {!reviewedAt && (
        <p className="text-xs font-semibold text-amber-900">Leia a resposta do {tipo} e dê o OK para concluir esta etapa.</p>
      )}
      <label htmlFor={fieldId} className="block text-xs font-medium text-gray-700">Consideração do DH {hasAlert ? '(obrigatória)' : '(opcional)'}</label>
      {hasAlert && (
        <p className="text-xs text-red-700">Há um alerta de conduta com menores nesta resposta. Escreva o que foi apurado e o que o DH decidiu.</p>
      )}
      <textarea id={fieldId} rows={3} required={hasAlert} value={text} onChange={e => setText(e.target.value)}
        placeholder={hasAlert ? 'Com quem conversou, o que apurou e o que decidiu' : 'Algo a observar ou conversar com o candidato?'}
        className="w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-amber-300" />
      <p className="text-xs text-gray-600">Quem analisa esta inscrição vê a consideração. O candidato não vê.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => salvar(true)} disabled={isPending || (hasAlert && !text.trim())}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 sm:min-h-0">
          <Check className="size-4" />
          {isPending && pendingAction === 'ok' ? 'Salvando…' : reviewedAt ? 'Salvar consideração' : 'OK, conferi a resposta'}
        </button>
        {editing && (
          <button type="button" onClick={() => { setText(notes ?? ''); setEditing(false) }} disabled={isPending}
            className="rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-white">Cancelar</button>
        )}
      </div>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  )
}
