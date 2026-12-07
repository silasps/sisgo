'use client'

import { useActionState } from 'react'
import { KeyRound } from 'lucide-react'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { definirSenhaInicial } from './actions'

const input = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400'

export function TrocarSenhaInicialForm({ slug }: { slug: string }) {
  const [state, action] = useActionState(definirSenhaInicial.bind(null, slug), null)

  return (
    <form action={action} className="space-y-3">
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Nova senha</label>
        <input type="password" name="password" required minLength={6} autoFocus autoComplete="new-password" className={input} />
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-500 mb-1">Confirmar nova senha</label>
        <input type="password" name="confirm" required minLength={6} autoComplete="new-password" className={input} />
      </div>
      <p className="text-xs text-gray-400">Precisa ser diferente da senha provisória que você recebeu.</p>
      {state?.error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      )}
      <SubmitButton pendingText="Salvando…"
        className="w-full flex items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-60">
        <KeyRound size={14} /> Salvar e continuar
      </SubmitButton>
    </form>
  )
}
