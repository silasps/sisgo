'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { EXIT_RATINGS } from '@/lib/staff/exitInterview'
import { responderEntrevistaSaida } from '@/lib/staff/terminationActions'

const pill = (on: boolean) =>
  `cursor-pointer rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${on ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`

function Choice({ name, options, value, onChange }: { name: string; options: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([v, l]) => (
        <label key={v} className={pill(value === v)}>
          <input type="radio" name={name} value={v} className="sr-only" checked={value === v} onChange={() => onChange(v)} />{l}
        </label>
      ))}
    </div>
  )
}

export function ExitInterviewForm({ token }: { token: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [ratings, setRatings] = useState<Record<string, string>>({})
  const [concorda, setConcorda] = useState('')
  const [aconteceu, setAconteceu] = useState('')
  const [conversar, setConversar] = useState('')
  const [voltaria, setVoltaria] = useState('')

  function submit(fd: FormData) {
    setError(null)
    start(async () => {
      const res = await responderEntrevistaSaida(token, fd)
      if ('error' in res) { setError(res.error); return }
      router.refresh()
    })
  }

  const box = 'rounded-xl border border-gray-200 bg-white p-4 space-y-2'
  const label = 'text-sm font-medium text-gray-800'
  const area = 'w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200'

  return (
    <form action={submit} className="space-y-3">
      <div className={box}>
        <p className={label}>De 1 a 5, como foi…</p>
        {EXIT_RATINGS.map(r => (
          <div key={r.key} className="flex flex-col gap-1 py-1 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-sm text-gray-600">{r.label}</span>
            <Choice name={`rating_${r.key}`} options={[1, 2, 3, 4, 5].map(n => [String(n), String(n)])}
              value={ratings[r.key] ?? ''} onChange={v => setRatings(x => ({ ...x, [r.key]: v }))} />
          </div>
        ))}
      </div>
      <div className={box}>
        <p className={label}>Você concorda com a forma como o seu desligamento foi conduzido?</p>
        <Choice name="concorda" options={[['sim', 'Sim'], ['em_parte', 'Em parte'], ['nao', 'Não']]} value={concorda} onChange={setConcorda} />
      </div>
      <div className={box}>
        <p className={label}>O que a base faz bem?</p>
        <textarea name="pontos_fortes" rows={2} className={area} />
      </div>
      <div className={box}>
        <p className={label}>O que poderia melhorar?</p>
        <textarea name="melhorias" rows={2} className={area} />
      </div>
      <div className={box}>
        <p className={label}>Aconteceu algo durante o seu tempo aqui que a liderança precisa saber?</p>
        <Choice name="aconteceu_algo" options={[['nao', 'Não'], ['sim', 'Sim']]} value={aconteceu} onChange={setAconteceu} />
        {aconteceu === 'sim' && <textarea name="aconteceu_texto" rows={3} className={area} placeholder="Conte o que aconteceu — é sigiloso." />}
      </div>
      <div className={box}>
        <p className={label}>Gostaria de conversar com alguém da liderança?</p>
        <Choice name="quer_conversar" options={[['nao', 'Não'], ['sim', 'Sim']]} value={conversar} onChange={setConversar} />
      </div>
      <div className={box}>
        <p className={label}>Você voltaria a servir aqui no futuro?</p>
        <Choice name="voltaria" options={[['sim', 'Sim'], ['talvez', 'Talvez'], ['nao', 'Não']]} value={voltaria} onChange={setVoltaria} />
      </div>
      <div className={box}>
        <p className={label}>Mais alguma coisa que queira deixar? (opcional)</p>
        <textarea name="outros" rows={2} className={area} />
      </div>
      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button type="submit" disabled={pending}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
        {pending && <Loader2 className="size-4 animate-spin" />}
        {pending ? 'Enviando…' : 'Enviar respostas'}
      </button>
    </form>
  )
}
