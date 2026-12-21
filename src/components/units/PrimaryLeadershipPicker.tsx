'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, Star } from 'lucide-react'
import type { PrimaryLeadershipInfo } from '@/lib/units/primaryLeadership'
import { describeChange } from '@/lib/units/primaryLeadershipFormat'
import { definirLiderancaPrincipal } from '@/lib/units/primaryLeadershipActions'

// Liderança principal de quem lidera mais de um ministério/escola
// (lib/units/primaryLeadership). Em Minha conta o próprio líder escolhe; na
// ficha da pessoa a gestão escolhe. Embaixo, o registro de quem mudou.
export function PrimaryLeadershipPicker({ orgId, slug, targetUserId, info, self, firstName }: {
  orgId: string
  slug: string
  targetUserId: string
  info: PrimaryLeadershipInfo
  /** true = Minha conta (o próprio líder); false = gestão na ficha da pessoa. */
  self: boolean
  firstName: string
}) {
  const router = useRouter()
  const initial = info.primary ? `${info.primary.type}:${info.primary.id}` : ''
  const [choice, setChoice] = useState(initial)
  const [pending, start] = useTransition()

  function save() {
    const [type, id] = choice.split(':') as ['school' | 'ministry', string]
    start(async () => {
      const res = await definirLiderancaPrincipal(orgId, slug, targetUserId, type, id)
      if ('error' in res) { toast.error(res.error); return }
      toast.success('Liderança principal salva.')
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5">
      <h2 className="flex items-center gap-1.5 font-semibold text-gray-900"><Star className="size-4 text-amber-500" /> {self ? 'Minha liderança principal' : 'Liderança principal'}</h2>
      <p className="mt-1 text-xs text-gray-500">
        {self ? 'Você lidera' : `${firstName} lidera`} {info.leaderships.length} {info.leaderships.length === 1 ? 'unidade' : 'unidades'}.
        {' '}Marque a principal, onde há mais atuação. Ela aparece para a base e vira a área no cadastro.
        {self ? ' A gestão (DH, liderança da base) também pode mudar, e fica registrado aqui.' : ` ${firstName} vê em Minha conta quem mudou.`}
      </p>
      <div className="mt-3 space-y-1.5">
        {info.leaderships.map(l => {
          const key = `${l.type}:${l.id}`
          return (
            <label key={key} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${choice === key ? 'border-amber-300 bg-amber-50' : 'border-gray-200 hover:bg-gray-50'}`}>
              <input type="radio" name="primary" checked={choice === key} onChange={() => setChoice(key)} />
              <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">{l.type === 'school' ? 'Escola' : 'Ministério'}</span>
              <span className="min-w-0 flex-1 truncate text-gray-800">{l.name}</span>
              {initial === key && info.explicit && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Principal</span>}
            </label>
          )
        })}
      </div>
      {!info.explicit && <p className="mt-2 text-xs text-amber-700">Ainda não foi marcada uma liderança principal.</p>}
      <button type="button" onClick={save} disabled={pending || !choice || (choice === initial && info.explicit)}
        className="mt-3 inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50">
        {pending && <Loader2 className="size-4 animate-spin" />}
        {pending ? 'Salvando…' : 'Salvar principal'}
      </button>
      {info.history.length > 0 && (
        <div className="mt-4 border-t border-gray-100 pt-3">
          <p className="mb-1 text-xs font-semibold text-gray-500">Registro de mudanças</p>
          <ul className="space-y-0.5">
            {info.history.map(c => <li key={c.id} className="text-xs text-gray-500">{describeChange(c, self)}</li>)}
          </ul>
        </div>
      )}
    </section>
  )
}
