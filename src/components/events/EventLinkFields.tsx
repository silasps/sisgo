import { vinculoValue, type EventLinkOptions, type EventLinkValue } from '@/lib/events/eventOwnership'

const selectCls = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-400'

/**
 * "Quem organiza" e "Ligado a" do evento (lib/events/eventOwnership.ts) —
 * em Novo evento e em Configurar. Selects simples: a turma vem agrupada
 * debaixo da escola, então não precisa de um segundo campo dependente.
 */
export function EventLinkFields({ options, value }: { options: EventLinkOptions; value: EventLinkValue }) {
  return (
    <>
      <div>
        <label htmlFor="ev-organizer" className="block text-xs font-medium text-gray-500 mb-1">Quem organiza</label>
        <select id="ev-organizer" name="organizer" defaultValue={value.ministryId ?? ''} className={selectCls}>
          <option value="">A base (nenhum ministério)</option>
          {options.ministries.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <p className="text-[11px] text-gray-400 mt-1">Quem lidera o ministério escolhido também gerencia o evento.</p>
      </div>
      <div>
        <label htmlFor="ev-vinculo" className="block text-xs font-medium text-gray-500 mb-1">Ligar a uma escola ou turma</label>
        <select id="ev-vinculo" name="vinculo" defaultValue={vinculoValue(value)} className={selectCls}>
          <option value="">Não ligar — evento independente</option>
          {options.schools.map(s => (
            <optgroup key={s.id} label={s.name}>
              <option value={`school:${s.id}`}>{s.name} (a escola toda)</option>
              {s.classes.map(c => <option key={c.id} value={`class:${c.id}`}>{s.name} — {c.name}</option>)}
            </optgroup>
          ))}
        </select>
        <p className="text-[11px] text-gray-400 mt-1">Opcional. Ligado, o evento aparece na tela da escola e quem lidera a escola também gerencia o evento.</p>
      </div>
    </>
  )
}
