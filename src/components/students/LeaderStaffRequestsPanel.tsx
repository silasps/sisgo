'use client'

import { useActionState } from 'react'
import { HandHeart } from 'lucide-react'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { darParecerPedidoObreiro, type StaffRequestActionState } from '@/lib/students/staffRequestActions'

export type LeaderStaffRequestItem = {
  id: string
  personName: string
  className: string | null
  destinationLabel: string
  motivation: string
  createdAt: string
}

// Página da escola (aba Geral), só para o líder/gestão: pedidos de alunos
// para servir como obreiro esperando o parecer. O parecer vai junto com a
// pré-inscrição de obreiro para o DH (lib/students/staffRequestActions).
export function LeaderStaffRequestsPanel({ slug, schoolId, items }: { slug: string; schoolId: string; items: LeaderStaffRequestItem[] }) {
  return (
    <details open className="mx-3 mt-3 lg:mx-4 lg:mt-4 rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3">
      <summary className="cursor-pointer flex items-center gap-2 text-xs font-semibold text-brand-700 uppercase tracking-wide">
        <HandHeart size={14} className="flex-shrink-0" />
        {items.length === 1 ? '1 aluno quer servir como obreiro' : `${items.length} alunos querem servir como obreiro`}
      </summary>
      <p className="text-xs text-gray-600 mt-2">
        Dê o seu parecer. Depois dele, o pedido vira uma pré-inscrição de obreiro e segue para o DH e o ministério escolhido. O aluno não vê o parecer.
      </p>
      <div className="mt-3 space-y-3">
        {items.map(item => <RequestRow key={item.id} slug={slug} schoolId={schoolId} item={item} />)}
      </div>
    </details>
  )
}

function RequestRow({ slug, schoolId, item }: { slug: string; schoolId: string; item: LeaderStaffRequestItem }) {
  const [state, send] = useActionState<StaffRequestActionState, FormData>(darParecerPedidoObreiro.bind(null, slug, schoolId), null)
  if (state?.ok) {
    return <p className="text-sm text-emerald-700 bg-white rounded-lg border border-emerald-200 px-3 py-2">Parecer enviado: o pedido de {item.personName} seguiu para o DH.</p>
  }
  return (
    <form action={send} className="bg-white rounded-lg border border-gray-200 p-3 space-y-2">
      <input type="hidden" name="request_id" value={item.id} />
      <div>
        <p className="text-sm font-semibold text-gray-900">{item.personName}</p>
        <p className="text-xs text-gray-500">
          {item.className ? `${item.className} · ` : ''}{item.destinationLabel} · pedido em {new Date(item.createdAt).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
        </p>
        <p className="text-sm text-gray-700 mt-1 whitespace-pre-line">{item.motivation}</p>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <label className="flex items-center gap-1.5"><input type="radio" name="opinion" value="recomendo" required /> Recomendo</label>
        <label className="flex items-center gap-1.5"><input type="radio" name="opinion" value="recomendo_ressalvas" /> Recomendo com ressalvas</label>
        <label className="flex items-center gap-1.5"><input type="radio" name="opinion" value="nao_recomendo" /> Não recomendo</label>
      </div>
      <textarea name="comment" rows={2} placeholder="Comentário para o DH (obrigatório com ressalvas ou sem recomendação)"
        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 resize-none" />
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <SubmitButton className="px-3 py-1.5 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors">
        Enviar parecer
      </SubmitButton>
    </form>
  )
}
