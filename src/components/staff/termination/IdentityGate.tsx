'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { verificarIdentidadeDesligamento, verificarIdentidadeEntrevista } from '@/lib/staff/terminationActions'

// Links pessoais (formulário de desligamento e entrevista de saída): antes
// de abrir, a pessoa confirma um dado da ficha (CPF ou data de nascimento).
// Ver lib/staff/terminationLink.
export function IdentityGate({ scope, slug, token, cpf, birth }: {
  scope: 'form' | 'interview'; slug: string; token: string; cpf: boolean; birth: boolean
}) {
  const router = useRouter()
  const [useBirth, setUseBirth] = useState(!cpf)
  const [error, setError] = useState<string | null>(null)
  const [value, setValue] = useState('')
  const [pending, start] = useTransition()

  function submit(fd: FormData) {
    setError(null)
    start(async () => {
      const res = scope === 'form'
        ? await verificarIdentidadeDesligamento(slug, token, fd)
        : await verificarIdentidadeEntrevista(slug, token, fd)
      if ('error' in res) { setError(res.error); return }
      router.refresh()
    })
  }

  return (
    <form action={submit} className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
      <p className="text-sm text-gray-600">Este link é só seu. Para abrir {scope === 'form' ? 'o formulário' : 'as perguntas'}, confirme {useBirth ? 'a sua data de nascimento' : 'o seu CPF'}.</p>
      {useBirth ? (
        <input key="birth" type="date" name="birth_date" required value={value} onChange={e => setValue(e.target.value)} aria-label="Data de nascimento"
          className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200" />
      ) : (
        <input key="cpf" name="cpf" required inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" value={value} onChange={e => setValue(e.target.value)}
          className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200" />
      )}
      {cpf && birth && (
        <button type="button" onClick={() => { setUseBirth(!useBirth); setValue(''); setError(null) }} className="text-xs font-medium text-indigo-700 underline">
          {useBirth ? 'Prefiro usar o CPF' : 'Prefiro usar a data de nascimento'}
        </button>
      )}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button type="submit" disabled={pending || !value}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
        {pending && <Loader2 className="size-4 animate-spin" />}
        {pending ? 'Confirmando…' : 'Continuar'}
      </button>
    </form>
  )
}
