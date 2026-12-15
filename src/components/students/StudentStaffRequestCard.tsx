'use client'

import { useActionState } from 'react'
import { HandHeart, Clock, CheckCircle2 } from 'lucide-react'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { ConfirmSubmitButton } from '@/components/ui/ConfirmSubmitButton'
import { solicitarEntradaObreiro, cancelarPedidoObreiro, type StaffRequestActionState } from '@/lib/students/staffRequestActions'

type Option = { value: string; label: string }

type Props = {
  slug: string
  schoolName: string
  theoryEndsOn: string | null
  request: { id: string; status: 'aguardando_lider' | 'encaminhado' | 'cancelado'; destinationLabel: string } | null
  ministries: Option[]
  schools: Option[]
}

const fmt = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })

// Aluno da ETED pede para servir como obreiro no fim da fase teórica
// (lib/students/staffRequest). O aluno não vê o parecer do líder — só que o
// pedido está com o líder ou que já foi encaminhado.
export function StudentStaffRequestCard({ slug, schoolName, theoryEndsOn, request, ministries, schools }: Props) {
  const [state, send] = useActionState<StaffRequestActionState, FormData>(solicitarEntradaObreiro.bind(null, slug), null)
  const [cancelState, cancel] = useActionState<StaffRequestActionState, FormData>(cancelarPedidoObreiro.bind(null, slug), null)

  if (request?.status === 'encaminhado') {
    return (
      <div className="bg-white border border-emerald-200 rounded-2xl p-5 flex gap-3">
        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold text-gray-900">Seu pedido para servir como obreiro foi encaminhado</p>
          <p className="text-sm text-gray-600 mt-1">
            O líder da escola já analisou e o pedido seguiu para o DH ({request.destinationLabel.toLowerCase()}).
            A base vai entrar em contato com você sobre os próximos passos.
          </p>
        </div>
      </div>
    )
  }

  if (request?.status === 'aguardando_lider') {
    return (
      <div className="bg-white border border-amber-200 rounded-2xl p-5">
        <div className="flex gap-3">
          <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold text-gray-900">Seu pedido para servir como obreiro está com o líder da escola</p>
            <p className="text-sm text-gray-600 mt-1">
              Onde quer servir: {request.destinationLabel}. Depois do parecer do líder, o pedido segue para o DH.
            </p>
            <form action={cancel} className="mt-3">
              <input type="hidden" name="request_id" value={request.id} />
              <ConfirmSubmitButton
                confirmMessage="Cancelar o seu pedido para servir como obreiro? Você pode pedir de novo depois."
                className="text-sm text-red-600 hover:text-red-700 font-medium"
                loadingLabel="Cancelando…"
              >
                Cancelar pedido
              </ConfirmSubmitButton>
              {cancelState?.error && <p className="text-sm text-red-600 mt-2">{cancelState.error}</p>}
            </form>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="bg-white border border-brand-200 rounded-2xl p-5">
      <div className="flex gap-3">
        <HandHeart className="w-5 h-5 text-brand-600 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-gray-900">Quer servir na base depois da {schoolName}?</p>
          <p className="text-sm text-gray-600 mt-1">
            {theoryEndsOn ? `A fase teórica termina em ${fmt(theoryEndsOn)}. ` : ''}
            Se você sente que Deus está te chamando para ficar como obreiro, conte para nós. O líder da escola dá um parecer e o pedido segue para o DH.
          </p>
          <form action={send} className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Onde quer servir</label>
              <select name="destino" defaultValue="" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-400">
                <option value="">Ainda não sei</option>
                {ministries.length > 0 && (
                  <optgroup label="Ministérios">
                    {ministries.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </optgroup>
                )}
                {schools.length > 0 && (
                  <optgroup label="Escolas">
                    {schools.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </optgroup>
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">Por que você quer servir?</label>
              <textarea name="motivation" rows={3} required minLength={10}
                placeholder="Conte um pouco do que Deus tem falado com você e por que quer ficar."
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 resize-none" />
            </div>
            {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
            <SubmitButton className="px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors">
              Enviar pedido
            </SubmitButton>
          </form>
        </div>
      </div>
    </div>
  )
}
