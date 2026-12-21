'use client'

import { useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { SENDER_REPORT_MIN, TRANSFER_CRITERIA, scoreFieldName } from '@/lib/staff/transferEvaluation'

type Option = { id: string; name: string }
type FormAction = (formData: FormData) => void | Promise<void>

const INPUT = 'w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-brand-400'
const FIELD = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300'
const SCORES = Array.from({ length: 11 }, (_, i) => i)

/**
 * Ações do líder sobre um membro no Quadro de Obreiros do ministério.
 *
 * Transferir abre uma janela: destino (primeiro o tipo — ministério ou
 * escola, mesma lógica do "Definir como líder" da gestão — e depois a lista),
 * motivo da saída, avaliação de 0 a 10 por critério e um relato descritivo
 * obrigatório (lib/staff/transferEvaluation). O líder de destino e o DH leem
 * isso antes de decidir.
 *
 * Remover (pedido ao DH) abre numa linha inteira abaixo do nome: o pai é
 * `flex flex-wrap` e a raiz aqui é `contents`.
 *
 * Campos — transferir: person_id, destination ("ministry:id" | "school:id"),
 * reason, score_<critério>, sender_report. Remover: person_id, notes.
 */
export function MemberMoveActions({ personId, personName, ministries, schools, transferAction, removeAction }: {
  personId: string
  personName: string
  ministries: Option[]
  schools: Option[]
  transferAction: FormAction
  /** Sem isso (ex.: DH no próprio ministério do DH, que já remove direto) só aparece "Transferir". */
  removeAction?: FormAction
}) {
  const [transferOpen, setTransferOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [unitType, setUnitType] = useState<'ministry' | 'school'>(ministries.length > 0 ? 'ministry' : 'school')
  const [reportLength, setReportLength] = useState(0)
  const canTransfer = ministries.length > 0 || schools.length > 0
  const options = unitType === 'school' ? schools : ministries
  const firstName = personName.split(' ')[0]

  return (
    <div className="contents">
      <div className="flex shrink-0 items-center gap-3 text-xs">
        {canTransfer && (
          <button type="button" onClick={() => { setTransferOpen(true); setRemoveOpen(false) }}
            className="font-medium text-blue-500 transition-colors hover:text-blue-700">
            Transferir
          </button>
        )}
        {removeAction && (
          <button type="button" onClick={() => setRemoveOpen(o => !o)} aria-expanded={removeOpen}
            className={`font-medium transition-colors ${removeOpen ? 'text-red-600' : 'text-red-400 hover:text-red-600'}`}>
            Remover
          </button>
        )}
      </div>

      {removeOpen && removeAction && (
        <form action={removeAction} className="mt-2 basis-full space-y-2 rounded-lg border border-red-100 bg-red-50/50 p-3">
          <input type="hidden" name="person_id" value={personId} />
          <p className="text-xs font-semibold text-red-900">Pedir ao DH para remover da equipe</p>
          <input name="notes" placeholder="Motivo (opcional)" className={INPUT} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRemoveOpen(false)}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-100 disabled:opacity-50">
              Cancelar
            </button>
            <SubmitButton pendingText="Enviando…"
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60">
              Enviar solicitação
            </SubmitButton>
          </div>
        </form>
      )}

      <Modal open={transferOpen} onClose={() => setTransferOpen(false)} hideFooter closeOnBackdropClick={false}
        title={`Transferir ${personName}`}
        subtitle="O líder que vai receber e o DH leem esta avaliação antes de decidir. A pessoa não vê.">
        <form action={transferAction} className="space-y-6 p-5">
          <input type="hidden" name="person_id" value={personId} />

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-gray-800">Para onde</h3>
            <div className="flex flex-col gap-2 sm:flex-row">
              <select value={unitType} onChange={e => setUnitType(e.target.value as 'ministry' | 'school')}
                aria-label="Tipo de destino" className={`${FIELD} sm:w-40`}>
                {ministries.length > 0 && <option value="ministry">Ministério</option>}
                {schools.length > 0 && <option value="school">Escola</option>}
              </select>
              <select key={unitType} name="destination" required defaultValue="" aria-label="Destino" className={`${FIELD} sm:flex-1`}>
                <option value="" disabled>Para qual {unitType === 'school' ? 'escola' : 'ministério'}?</option>
                {options.map(o => <option key={o.id} value={`${unitType}:${o.id}`}>{o.name}</option>)}
              </select>
            </div>
          </section>

          <section className="space-y-2">
            <label htmlFor={`reason-${personId}`} className="block text-sm font-semibold text-gray-800">
              Motivo da saída <span className="text-red-500">*</span>
            </label>
            <textarea id={`reason-${personId}`} name="reason" required rows={3}
              placeholder={`Por que ${firstName} está saindo do ministério?`} className={FIELD} />
          </section>

          <section className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-gray-800">Avaliação do período no ministério <span className="text-red-500">*</span></h3>
              <p className="text-xs text-gray-500">De 0 (muito abaixo do esperado) a 10 (excelente).</p>
            </div>
            {TRANSFER_CRITERIA.map(c => (
              <fieldset key={c.key} className="space-y-1.5">
                <legend className="text-xs font-medium text-gray-800">{c.label}</legend>
                <p className="text-[11px] text-gray-500">{c.hint}</p>
                <div className="grid grid-cols-11 gap-1">
                  {SCORES.map(n => (
                    // `relative`: o rádio escondido (sr-only, absolute) fica preso
                    // aqui dentro e rola junto com a lista — sem isso ele se
                    // posicionava pela caixa da janela e, no iPhone, o foco
                    // rolava a janela inteira (cabeçalho sumia, metade em branco).
                    <label key={n} className="relative cursor-pointer">
                      <input type="radio" name={scoreFieldName(c.key)} value={n} required className="peer sr-only" />
                      <span className="flex h-8 items-center justify-center rounded-md border border-gray-200 text-xs font-semibold tabular-nums text-gray-600 transition-colors hover:border-blue-300 hover:bg-blue-50 peer-checked:border-blue-600 peer-checked:bg-blue-600 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-blue-300">
                        {n}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </section>

          <section className="space-y-2">
            <label htmlFor={`report-${personId}`} className="block text-sm font-semibold text-gray-800">
              Sobre {firstName} <span className="text-red-500">*</span>
            </label>
            <p className="text-xs text-gray-500">
              Conte com detalhes para o líder que vai receber: como foi o tempo aqui, pontos fortes, o que ainda precisa
              desenvolver, cuidados e o que ajuda {firstName} a dar o melhor.
            </p>
            <textarea id={`report-${personId}`} name="sender_report" required minLength={SENDER_REPORT_MIN} rows={6}
              onChange={e => setReportLength(e.target.value.trim().length)} className={FIELD} />
            <p className={`text-right text-[11px] ${reportLength >= SENDER_REPORT_MIN ? 'text-green-600' : 'text-gray-400'}`}>
              {reportLength >= SENDER_REPORT_MIN ? `${reportLength} caracteres` : `${reportLength}/${SENDER_REPORT_MIN} caracteres no mínimo`}
            </p>
          </section>

          <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
            <button type="button" onClick={() => setTransferOpen(false)}
              className="rounded-lg px-4 py-2 text-sm font-medium text-gray-500 hover:bg-gray-100 disabled:opacity-50">
              Cancelar
            </button>
            <SubmitButton pendingText="Enviando…"
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60">
              Solicitar transferência
            </SubmitButton>
          </div>
        </form>
      </Modal>
    </div>
  )
}
