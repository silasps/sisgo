'use client'

import { useState } from 'react'

// "Função em <destino>" no OK final do DH: Obreiro, Líder ou Outro (função
// específica de obreiro, ex. Ajuda, Suporte — digitada). No ministério, as
// funções já cadastradas nele também aparecem.
// Campos: role_choice ('obreiro' | 'lider' | 'outro' | 'funcao'), role (texto:
// escola grava em school_staff.role; ministério cria/acha a função pelo nome),
// role_id (função do ministério escolhida na lista).
export function UnitFunctionField({ toName, toUnitType, roleOptions, defaultRoleId, defaultRoleText, inputClassName }: {
  toName: string
  toUnitType: 'school' | 'ministry'
  roleOptions: Array<{ id: string; name: string }>
  defaultRoleId: string | null
  defaultRoleText: string | null
  inputClassName: string
}) {
  // Funções do ministério chamadas "Obreiro"/"Líder" já estão nas opções fixas.
  const isFixed = (name: string) => ['obreiro', 'líder', 'lider'].includes(name.trim().toLowerCase())
  const extraRoles = roleOptions.filter(r => !isFixed(r.name))

  const initial = (() => {
    if (toUnitType === 'ministry') {
      const r = roleOptions.find(o => o.id === defaultRoleId)
      if (!r) return { choice: 'obreiro', text: '' }
      if (isFixed(r.name)) return { choice: r.name.trim().toLowerCase().startsWith('l') ? 'lider' : 'obreiro', text: '' }
      return { choice: `funcao:${r.id}`, text: '' }
    }
    const t = defaultRoleText?.trim() ?? ''
    if (!t || t.toLowerCase() === 'obreiro') return { choice: 'obreiro', text: '' }
    if (['líder', 'lider'].includes(t.toLowerCase())) return { choice: 'lider', text: '' }
    return { choice: 'outro', text: t }
  })()

  const [choice, setChoice] = useState(initial.choice)
  const [text, setText] = useState(initial.text)
  const roleIdChosen = choice.startsWith('funcao:') ? choice.slice('funcao:'.length) : ''

  return (
    <div className="space-y-2">
      <label className="block text-[11px] text-purple-800 mb-1">Função em {toName}</label>
      <input type="hidden" name="role_choice" value={roleIdChosen ? 'funcao' : choice} />
      <input type="hidden" name="role_id" value={roleIdChosen} />
      <select value={choice} onChange={e => setChoice(e.target.value)} className={inputClassName}>
        <option value="obreiro">Obreiro</option>
        <option value="lider">Líder</option>
        {extraRoles.map(r => <option key={r.id} value={`funcao:${r.id}`}>{r.name}</option>)}
        <option value="outro">Outro (digitar a função)</option>
      </select>
      {choice === 'outro' ? (
        <input
          name="role"
          value={text}
          onChange={e => setText(e.target.value)}
          required
          placeholder="Ex.: Ajuda, Suporte, Monitor"
          className={inputClassName}
        />
      ) : (
        <input type="hidden" name="role" value={choice === 'lider' ? 'Líder' : 'Obreiro'} />
      )}
      {choice === 'lider' && (
        <p className="text-[11px] text-purple-700">Com o OK final, passa a liderar {toName} junto com quem já lidera.</p>
      )}
      {choice === 'outro' && (
        <p className="text-[11px] text-purple-700">Continua como obreiro, com essa função específica.</p>
      )}
    </div>
  )
}
