'use client'

import { useState } from 'react'
import { BedDouble } from 'lucide-react'
import Link from '@/components/ui/PrefetchLink'
import { EmptyState } from '@/components/ui/EmptyState'
import { isLodgingOpen, type HospedagemInscricao } from '@/lib/hospedagemInscricoes'

const fmt = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : null)
const waiting = (d: string) => {
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)
  return days <= 0 ? 'Chegou hoje' : `Esperando há ${days} dia${days === 1 ? '' : 's'}`
}

/** Inscrições para a hospitalidade: abre só no que precisa da resposta dela. */
export function HospedagemInscricoesList({ slug, rows }: { slug: string; rows: HospedagemInscricao[] }) {
  const [filter, setFilter] = useState<'abertos' | 'respondidos'>('abertos')
  const open = rows.filter(r => isLodgingOpen(r.status))
  const answered = rows.filter(r => !isLodgingOpen(r.status)).reverse()
  const shown = filter === 'abertos' ? open : answered
  const options = [
    { key: 'abertos' as const, label: 'Precisa da hospitalidade', count: open.length },
    { key: 'respondidos' as const, label: 'Já respondidos', count: answered.length },
  ]
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar pedidos de hospedagem">
        {options.map(o => (
          <button key={o.key} type="button" aria-pressed={filter === o.key} onClick={() => setFilter(o.key)}
            className={`min-h-11 rounded-xl border px-4 text-sm font-semibold transition-colors ${filter === o.key ? 'border-brand-300 bg-brand-50 text-brand-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}>
            {o.label} ({o.count})
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={BedDouble}
          title={filter === 'abertos' ? 'Nenhuma inscrição esperando a hospitalidade' : 'Nenhum pedido respondido ainda'}
          description={filter === 'abertos' ? 'Quando o DH ou a escola pedir hospedagem para alguém, o pedido aparece aqui.' : 'Os pedidos que você responder ficam guardados aqui.'} />
      ) : (
        <ul className="space-y-2">
          {shown.map(r => (
            <li key={r.requestId} className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-gray-900">{r.nome}</p>
                <p className="text-sm text-gray-600">{[r.tipo, r.unidade].filter(Boolean).join(' · ')}</p>
                <p className="text-sm text-gray-600">
                  {fmt(r.chegada) ? `Chegada ${fmt(r.chegada)}` : 'Chegada sem data'}{fmt(r.saida) ? ` · Saída ${fmt(r.saida)}` : ''}
                </p>
                <p className="mt-0.5 text-xs text-gray-500">
                  {isLodgingOpen(r.status) ? waiting(r.criadoEm) : r.status === 'resolvido' ? 'Hospedagem resolvida' : 'Sem hospedagem disponível'}
                </p>
              </div>
              {isLodgingOpen(r.status) && (
                <Link href={`/${slug}/pendentes?pedido=${r.requestId}`}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600">
                  Responder
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
