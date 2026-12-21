'use client'

import { useState, useTransition, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Trash2 } from 'lucide-react'
import { useSidebarLeftClass } from '@/components/layout/account-context'

type Props = {
  id: string
  tipo: 'pre_inscricao' | 'aluno' | 'obreiro' | 'pre_inscricao_obreiro'
  action: (formData: FormData) => Promise<void>
  onOptimisticRemove?: (id: string) => void
  onOptimisticRestore?: (id: string) => void
  /** Responsável por uma inscrição de família (formulário de evento): quantos familiares estão ligados a ela. */
  familyMembers?: number
}

export function RecusarModal({ id, tipo, action, onOptimisticRemove, onOptimisticRestore, familyMembers }: Props) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const sidebarLeftClass = useSidebarLeftClass()

  function handleClose() {
    if (isPending) return
    setOpen(false)
    formRef.current?.reset()
  }

  function handleSubmit(formData: FormData) {
    const reason = (formData.get('reason') as string)?.trim()
    if (!reason) return
    // Some da lista imediatamente — o registro real (e a reconciliação
    // com o servidor) acontece em segundo plano, sem travar a tela.
    setOpen(false)
    onOptimisticRemove?.(id)
    toast.success('Recusa registrada')
    startTransition(async () => {
      try {
        await action(formData)
      } catch {
        onOptimisticRestore?.(id)
        toast.error('Não foi possível registrar a recusa — tente novamente')
      }
      router.refresh()
    })
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-xs px-3 py-1.5 bg-red-50 text-red-600 hover:bg-red-100 rounded-lg transition-colors"
      >
        Recusar
      </button>

      {open && (
        <div
          className={`fixed inset-0 ${sidebarLeftClass} z-50 flex items-center justify-center bg-black/50 p-4`}
          onClick={e => { if (e.target === e.currentTarget) handleClose() }}
        >
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="flex items-center justify-between p-5 border-b border-gray-100">
              <h2 className="font-semibold text-gray-900">Motivo da recusa</h2>
              <button type="button" onClick={handleClose}
                className="text-gray-400 hover:text-gray-600 text-lg leading-none transition-colors">✕</button>
            </div>

            <form ref={formRef} action={handleSubmit} className="p-5 space-y-4">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="tipo" value={tipo} />
              <input type="hidden" name="kind" value="recusa" />
              {!!familyMembers && (
                <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <input type="checkbox" name="group_too" defaultChecked className="mt-0.5" />
                  Recusar também os {familyMembers} familiar(es) desta inscrição de família
                </label>
              )}

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">
                  Motivo da recusa <span className="text-red-500">*</span>
                </label>
                <textarea
                  name="reason"
                  required
                  rows={4}
                  placeholder="Descreva o motivo da recusa para consulta futura..."
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
                />
                <p className="text-xs text-gray-400 mt-1">
                  Este motivo ficará registrado no histórico de recusas.
                </p>
              </div>

              {(tipo === 'aluno' || tipo === 'pre_inscricao') && (
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">
                    Palavra para o candidato (opcional)
                  </label>
                  <textarea
                    name="decision_note"
                    rows={2}
                    placeholder="Uma palavra de encorajamento ou explicação, se desejar..."
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
                  />
                  <label className="flex items-start gap-2 text-xs text-gray-600 mt-1.5">
                    <input type="checkbox" name="decision_note_shared" className="mt-0.5" />
                    Enviar esta mensagem ao candidato junto com o e-mail de recusa
                  </label>
                </div>
              )}

              <div className="flex gap-3 justify-end pt-1">
                <button type="button" onClick={handleClose} disabled={isPending}
                  className="px-4 py-2 text-sm text-gray-600 hover:text-gray-900 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50">
                  Cancelar
                </button>
                <button type="submit" disabled={isPending}
                  className="px-5 py-2 bg-red-500 hover:bg-red-600 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors">
                  {isPending ? 'Registrando…' : 'Confirmar recusa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}

// Ação totalmente separada da recusa: aqui o cadastro em si é que está
// errado (duplicata, e-mail/telefone trocado, engano de digitação) — não é
// uma avaliação do candidato. Por isso não tem "palavra para o candidato"
// nem e-mail de recusa, só o motivo (obrigatório) e um status próprio
// ('excluido') pra não misturar com recusas de verdade no histórico.
export function ExcluirModal({ id, tipo, action }: Props) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const sidebarLeftClass = useSidebarLeftClass()

  function handleClose() {
    if (isPending) return
    setOpen(false)
    formRef.current?.reset()
  }

  function handleSubmit(formData: FormData) {
    const reason = (formData.get('reason') as string)?.trim()
    if (!reason) return
    startTransition(async () => {
      try {
        await action(formData)
      } catch {
        toast.error('Não foi possível registrar a exclusão — tente novamente')
        return
      }
      setOpen(false)
      toast.success('Exclusão registrada')
      router.refresh()
    })
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Excluir cadastro"
        title="Excluir (cadastro duplicado ou por engano)"
        className="p-1.5 bg-red-50 text-red-600 hover:bg-red-100 rounded-lg transition-colors"
      >
        <Trash2 className="size-3.5" />
      </button>

      {open && (
        <div
          className={`fixed inset-0 ${sidebarLeftClass} z-50 flex items-center justify-center bg-black/50 p-4`}
          onClick={e => { if (e.target === e.currentTarget) handleClose() }}
        >
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="flex items-center justify-between p-5 border-b border-gray-100">
              <h2 className="font-semibold text-gray-900">Motivo da exclusão</h2>
              <button type="button" onClick={handleClose}
                className="text-gray-400 hover:text-gray-600 text-lg leading-none transition-colors">✕</button>
            </div>

            <form ref={formRef} action={handleSubmit} className="p-5 space-y-4">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="tipo" value={tipo} />
              <input type="hidden" name="kind" value="exclusao" />

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">
                  Motivo da exclusão <span className="text-red-500">*</span>
                </label>
                <textarea
                  name="reason"
                  required
                  rows={4}
                  placeholder="Ex.: cadastro duplicado, e-mail/telefone errado, inscrição feita por engano..."
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
                />
                <p className="text-xs text-gray-400 mt-1">
                  O registro não é apagado — fica em Finalizados, com este motivo, pra consulta futura.
                </p>
              </div>

              <div className="flex gap-3 justify-end pt-1">
                <button type="button" onClick={handleClose} disabled={isPending}
                  className="px-4 py-2 text-sm text-gray-600 hover:text-gray-900 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50">
                  Cancelar
                </button>
                <button type="submit" disabled={isPending}
                  className="px-5 py-2 bg-red-500 hover:bg-red-600 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors">
                  {isPending ? 'Registrando…' : 'Confirmar exclusão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
