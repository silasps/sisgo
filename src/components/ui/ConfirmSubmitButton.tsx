'use client'

import { useRef, useState } from 'react'
import { useFormStatus } from 'react-dom'
import { ConfirmModal } from './ConfirmModal'
import { gerundLabel } from './SubmitButton'

type Props = {
  confirmMessage: string
  className?: string
  title?: string
  /** Texto do modal enquanto a action roda (padrão: sai do rótulo — "Excluir" → "Excluindo…"). */
  loadingLabel?: string
  /** Outra action para este botão dentro de um form que já tem a sua (ex.: Excluir no form de edição). */
  formAction?: (formData: FormData) => void | Promise<void>
  /** Com formAction: envia sem validar os campos do form. */
  formNoValidate?: boolean
  children: React.ReactNode
}

// Botão de submit que pede confirmação num modal antes de mandar o form —
// pra ação destrutiva (cancelar, excluir) dentro de um form de Server
// Component simples. type="button" pra não submeter direto: o submit real
// só acontece via requestSubmit() depois de confirmar no modal.
export function ConfirmSubmitButton({ confirmMessage, className, title, loadingLabel, formAction, formNoValidate, children }: Props) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const submitRef = useRef<HTMLButtonElement>(null)
  // useFormStatus só enxerga o <form> ancestral — dá o "pending" real da
  // Server Action, não um estado local que a gente teria que zerar na mão
  // (a navegação do redirect() no fim da action desmonta tudo de qualquer
  // forma). Mantém o modal aberto em "Excluindo…" (etc.) até isso acontecer, em
  // vez de fechar na hora e deixar o botão parado sem feedback nenhum.
  const { pending } = useFormStatus()

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        title={title}
        onClick={() => setOpen(true)}
      >
        {children}
      </button>
      {formAction && (
        <button ref={submitRef} type="submit" formAction={formAction} formNoValidate={formNoValidate} hidden tabIndex={-1} aria-hidden />
      )}
      <ConfirmModal
        open={open}
        message={confirmMessage}
        loadingLabel={loadingLabel ?? gerundLabel(children) ?? gerundLabel(title) ?? 'Processando…'}
        loading={pending}
        onConfirm={() => {
          const form = buttonRef.current?.form
          if (submitRef.current) form?.requestSubmit(submitRef.current)
          else form?.requestSubmit()
        }}
        onCancel={() => setOpen(false)}
      />
    </>
  )
}
