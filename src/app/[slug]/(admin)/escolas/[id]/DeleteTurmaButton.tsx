'use client'

import { useRef, useState } from 'react'
import { useFormStatus } from 'react-dom'
import { ConfirmModal } from '@/components/ui/ConfirmModal'

// Lixeira da turma com trava: turma com aluno, inscrição enviada ou
// pré-inscrição não pode ser excluída (o modal explica e sugere desativar);
// fora isso, só exclui digitando o nome da turma. O servidor confere as
// duas coisas de novo (deleteTurma em ../actions.ts).
export function DeleteTurmaButton({
  classId,
  className: turmaName,
  blockReason,
  draftCount,
  action,
}: {
  classId: string
  className: string
  blockReason: string | null
  draftCount: number
  action: (formData: FormData) => Promise<void>
}) {
  return (
    <form action={action}>
      <input type="hidden" name="class_id" value={classId} />
      <DeleteTurmaInner turmaName={turmaName} blockReason={blockReason} draftCount={draftCount} />
    </form>
  )
}

function DeleteTurmaInner({ turmaName, blockReason, draftCount }: { turmaName: string; blockReason: string | null; draftCount: number }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const buttonRef = useRef<HTMLButtonElement>(null)
  const { pending } = useFormStatus()
  const norm = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
  const matches = norm(typed) === norm(turmaName)

  const message = blockReason
    ? `${blockReason} Por segurança, ela não pode ser excluída. Se não vai mais usar, desative a turma pelo ícone do olho.`
    : `Excluir a turma "${turmaName}" apaga a turma de vez e não pode ser desfeito.`

  return (
    <>
      {/* O modal vai pro <body> (portal), fora do <form>: o nome digitado segue por aqui. */}
      <input type="hidden" name="confirm_name" value={typed} />
      <button
        ref={buttonRef}
        type="button"
        title={blockReason ? 'Esta turma não pode ser excluída' : 'Excluir turma'}
        onClick={() => { setTyped(''); setOpen(true) }}
        className={blockReason
          ? 'p-1.5 rounded-lg text-gray-300 hover:text-gray-400 hover:bg-gray-50 transition-colors'
          : 'p-1.5 rounded-lg transition-colors text-gray-300 hover:text-red-500 hover:bg-red-50'}
      >
        <TrashIcon />
      </button>
      <ConfirmModal
        open={open}
        title={blockReason ? 'Não é possível excluir' : 'Excluir turma'}
        message={message}
        variant={blockReason ? 'warning' : 'danger'}
        confirmLabel="Excluir de vez"
        cancelLabel={blockReason ? 'Fechar' : 'Cancelar'}
        loadingLabel="Excluindo…"
        loading={pending}
        hideConfirm={!!blockReason}
        confirmDisabled={!matches}
        onConfirm={() => { if (matches) buttonRef.current?.form?.requestSubmit() }}
        onCancel={() => setOpen(false)}
      >
        {!blockReason && (
          <div className="space-y-2">
            {draftCount > 0 && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                {draftCount === 1
                  ? '1 pessoa abriu o formulário e não terminou. Esse rascunho fica sem turma.'
                  : `${draftCount} pessoas abriram o formulário e não terminaram. Esses rascunhos ficam sem turma.`}
              </p>
            )}
            <label className="block text-xs font-medium text-gray-600">
              Para confirmar, digite o nome da turma: <span className="font-semibold text-gray-900">{turmaName}</span>
            </label>
            <input
              value={typed}
              onChange={e => setTyped(e.target.value)}
              autoComplete="off"
              autoFocus
              disabled={pending}
              onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-300"
            />
          </div>
        )}
      </ConfirmModal>
    </>
  )
}

function TrashIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
      <polyline points="3 6 5 6 21 6"/>
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
    </svg>
  )
}
