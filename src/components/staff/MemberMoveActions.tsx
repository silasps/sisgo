'use client'

import { useState } from 'react'
import { SubmitButton } from '@/components/ui/SubmitButton'

type Option = { id: string; name: string }
type FormAction = (formData: FormData) => void | Promise<void>

const INPUT = 'w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-brand-400'

/**
 * Ações do líder sobre um membro no Quadro de Obreiros do ministério:
 * transferir — escolhe primeiro se o destino é ministério ou escola (escola
 * também é uma unidade, mesma lógica do "Definir como líder" da gestão) e
 * depois a lista — ou pedir a remoção ao DH.
 *
 * O formulário abre numa linha inteira abaixo do nome: o elemento pai é
 * `flex flex-wrap` e a raiz aqui é `contents`. Aberto ao lado do nome, ele
 * espremia o nome numa coluna estreita.
 *
 * Campos enviados: person_id + destination ("ministry:id" | "school:id") +
 * reason (transferir); person_id + notes (remover).
 */
export function MemberMoveActions({ personId, ministries, schools, transferAction, removeAction }: {
  personId: string
  ministries: Option[]
  schools: Option[]
  transferAction: FormAction
  removeAction: FormAction
}) {
  const [open, setOpen] = useState<'transfer' | 'remove' | null>(null)
  const [unitType, setUnitType] = useState<'ministry' | 'school'>(ministries.length > 0 ? 'ministry' : 'school')
  const canTransfer = ministries.length > 0 || schools.length > 0
  const options = unitType === 'school' ? schools : ministries
  const toggle = (k: 'transfer' | 'remove') => setOpen(o => (o === k ? null : k))
  const cancel = (
    <button type="button" onClick={() => setOpen(null)}
      className="rounded-lg px-3 py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-100 disabled:opacity-50">
      Cancelar
    </button>
  )

  return (
    <div className="contents">
      <div className="flex shrink-0 items-center gap-3 text-xs">
        {canTransfer && (
          <button type="button" onClick={() => toggle('transfer')} aria-expanded={open === 'transfer'}
            className={`font-medium transition-colors ${open === 'transfer' ? 'text-blue-700' : 'text-blue-500 hover:text-blue-700'}`}>
            Transferir
          </button>
        )}
        <button type="button" onClick={() => toggle('remove')} aria-expanded={open === 'remove'}
          className={`font-medium transition-colors ${open === 'remove' ? 'text-red-600' : 'text-red-400 hover:text-red-600'}`}>
          Remover
        </button>
      </div>

      {open === 'transfer' && (
        <form action={transferAction} className="mt-2 basis-full space-y-2 rounded-lg border border-blue-100 bg-blue-50/50 p-3">
          <input type="hidden" name="person_id" value={personId} />
          <p className="text-xs font-semibold text-blue-900">Transferir para</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <select value={unitType} onChange={e => setUnitType(e.target.value as 'ministry' | 'school')}
              aria-label="Tipo de destino" className={`${INPUT} sm:w-36`}>
              {ministries.length > 0 && <option value="ministry">Ministério</option>}
              {schools.length > 0 && <option value="school">Escola</option>}
            </select>
            <select key={unitType} name="destination" required defaultValue="" aria-label="Destino" className={`${INPUT} sm:flex-1`}>
              <option value="" disabled>Para qual {unitType === 'school' ? 'escola' : 'ministério'}?</option>
              {options.map(o => <option key={o.id} value={`${unitType}:${o.id}`}>{o.name}</option>)}
            </select>
          </div>
          <input name="reason" placeholder="Motivo (opcional)" className={INPUT} />
          <p className="text-[11px] text-blue-900/60">
            O líder de lá aceita ou recusa, e o DH dá o OK final.
          </p>
          <div className="flex justify-end gap-2">
            {cancel}
            <SubmitButton pendingText="Enviando…"
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60">
              Solicitar transferência
            </SubmitButton>
          </div>
        </form>
      )}

      {open === 'remove' && (
        <form action={removeAction} className="mt-2 basis-full space-y-2 rounded-lg border border-red-100 bg-red-50/50 p-3">
          <input type="hidden" name="person_id" value={personId} />
          <p className="text-xs font-semibold text-red-900">Pedir ao DH para remover da equipe</p>
          <input name="notes" placeholder="Motivo (opcional)" className={INPUT} />
          <div className="flex justify-end gap-2">
            {cancel}
            <SubmitButton pendingText="Enviando…"
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60">
              Enviar solicitação
            </SubmitButton>
          </div>
        </form>
      )}
    </div>
  )
}
