'use client'

import { useState } from 'react'
import { BedDouble, Plus, Trash2 } from 'lucide-react'
import type { EventAddon, EventPackage, PackageUnit } from '@/lib/school/eventForm'

// Editor de pacotes e adicionais do formulário de evento. Tudo vai num campo
// escondido (JSON) que a action normaliza (normalizePackages/normalizeAddons).

type PackageDraft = Omit<EventPackage, 'price' | 'capacity'> & { price: string; capacity: string }
type AddonDraft = Omit<EventAddon, 'price'> & { price: string }

const INPUT = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400'

function newId(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)
  return `${prefix}${rand}`
}

const toMoney = (value: number) => (value ? String(value).replace('.', ',') : '')
const parseMoney = (raw: string) => {
  // "1.250,50" (vírgula decimal) ou "80.5" (ponto decimal).
  const clean = raw.trim().replace(/[^\d.,]/g, '')
  const n = Number(clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0
}

const UNITS: { value: PackageUnit; label: string; hint: string }[] = [
  { value: 'pessoa', label: 'Por pessoa (período todo)', hint: 'Um valor fixo por pessoa.' },
  { value: 'dia', label: 'Por dia escolhido', hint: 'A pessoa marca os dias em que vem; paga por dia.' },
  { value: 'noite', label: 'Por noite', hint: 'Conta as noites pelas datas de chegada e saída (inclui hospedagem).' },
]

export function PackagesEditor({ packages, adicionais }: { packages: EventPackage[]; adicionais: EventAddon[] }) {
  const [pkgs, setPkgs] = useState<PackageDraft[]>(() => packages.map(p => ({ ...p, price: toMoney(p.price), capacity: p.capacity == null ? '' : String(p.capacity) })))
  const [addons, setAddons] = useState<AddonDraft[]>(() => adicionais.map(a => ({ ...a, price: toMoney(a.price) })))

  const packagesJson = JSON.stringify(pkgs.map(p => ({
    ...p, price: parseMoney(p.price), capacity: p.capacity.trim() ? Number(p.capacity) : null,
  })))
  const addonsJson = JSON.stringify(addons.map(a => ({ ...a, price: parseMoney(a.price) })))

  function updatePkg(id: string, patch: Partial<PackageDraft>) {
    setPkgs(list => list.map(p => {
      if (p.id !== id) return p
      const next = { ...p, ...patch }
      if (next.unit === 'noite') next.lodging = true
      return next
    }))
  }
  function updateAddon(id: string, patch: Partial<AddonDraft>) {
    setAddons(list => list.map(a => (a.id === id ? { ...a, ...patch } : a)))
  }

  return (
    <div className="space-y-5">
      <input type="hidden" name="packages_json" value={packagesJson} />
      <input type="hidden" name="adicionais_json" value={addonsJson} />

      <div className="space-y-3">
        {pkgs.map((p, i) => (
          <div key={p.id} className="rounded-lg border border-gray-200 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-gray-400">Pacote {i + 1}</span>
              <button type="button" onClick={() => setPkgs(list => list.filter(x => x.id !== p.id))}
                className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-800">
                <Trash2 className="size-3.5" aria-hidden /> Remover
              </button>
            </div>
            <input value={p.title} onChange={e => updatePkg(p.id, { title: e.target.value })} placeholder="Título (ex.: Evento + hospedagem)" className={INPUT} required />
            <textarea value={p.description} onChange={e => updatePkg(p.id, { description: e.target.value })} rows={2}
              placeholder="O que inclui (ex.: hospedagem em quarto coletivo, café da manhã, almoço e jantar)" className={`${INPUT} resize-y`} />
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="text-xs text-gray-600">
                Valor (R$)
                <input value={p.price} onChange={e => updatePkg(p.id, { price: e.target.value })} inputMode="decimal" placeholder="0,00" className={`${INPUT} mt-1`} />
              </label>
              <label className="text-xs text-gray-600 sm:col-span-2">
                Cobrado
                <select value={p.unit} onChange={e => updatePkg(p.id, { unit: e.target.value as PackageUnit })} className={`${INPUT} mt-1`}>
                  {UNITS.map(u => <option key={u.value} value={u.value}>{u.label}</option>)}
                </select>
              </label>
            </div>
            <p className="text-xs text-gray-400">{UNITS.find(u => u.value === p.unit)?.hint}</p>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={p.lodging} disabled={p.unit === 'noite'} onChange={e => updatePkg(p.id, { lodging: e.target.checked })} className="accent-brand-500" />
                <BedDouble className="size-4 text-gray-400" aria-hidden /> Inclui hospedagem
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                Limite de pessoas
                <input value={p.capacity} onChange={e => updatePkg(p.id, { capacity: e.target.value.replace(/\D/g, '') })} inputMode="numeric"
                  placeholder="sem limite" className="w-28 px-3 py-1.5 border border-gray-200 rounded-lg text-sm" />
              </label>
            </div>
          </div>
        ))}
        <button type="button"
          onClick={() => setPkgs(list => [...list, { id: newId('p'), title: '', description: '', price: '', unit: 'pessoa', lodging: false, capacity: '' }])}
          className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-100">
          <Plus className="size-3.5" aria-hidden /> Adicionar pacote
        </button>
      </div>

      <div className="space-y-3 border-t border-gray-100 pt-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Adicionais (opcionais)</h3>
          <p className="text-xs text-gray-400">Itens que cada pessoa pode marcar por cima do pacote (camiseta, traslado, kit...). Valor cheio, sem desconto por idade.</p>
        </div>
        {addons.map(a => (
          <div key={a.id} className="grid gap-2 rounded-lg border border-gray-200 p-3 sm:grid-cols-[1fr_8rem_auto]">
            <input value={a.title} onChange={e => updateAddon(a.id, { title: e.target.value })} placeholder="Título (ex.: Camiseta do evento)" className={INPUT} required />
            <input value={a.price} onChange={e => updateAddon(a.id, { price: e.target.value })} inputMode="decimal" placeholder="R$ 0,00" className={INPUT} />
            <button type="button" onClick={() => setAddons(list => list.filter(x => x.id !== a.id))}
              className="inline-flex items-center justify-center gap-1 text-xs font-semibold text-red-600 hover:text-red-800">
              <Trash2 className="size-3.5" aria-hidden /> Remover
            </button>
            <input value={a.description} onChange={e => updateAddon(a.id, { description: e.target.value })} placeholder="Descrição (opcional)" className={`${INPUT} sm:col-span-3`} />
          </div>
        ))}
        <button type="button" onClick={() => setAddons(list => [...list, { id: newId('a'), title: '', description: '', price: '' }])}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50">
          <Plus className="size-3.5" aria-hidden /> Adicionar adicional
        </button>
      </div>
    </div>
  )
}
