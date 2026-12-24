'use client'

import { useState } from 'react'

// Editor de campo que o formulário grava como lista JSON dentro de um texto
// (filhos, idiomas, cursos concluídos…): uma linha por item, em vez de
// mostrar o JSON cru num textarea.

export type ListColumn = {
  key: string
  label: string
  type?: 'text' | 'select' | 'date'
  options?: { value: string; label: string }[]
  placeholder?: string
  /** Mostra a idade ao lado do rótulo (campo de data de nascimento). */
  showAge?: boolean
  /** Peso na largura da linha (padrão 1). */
  grow?: number
  /** Largura mínima antes de quebrar a linha (padrão 9rem). */
  basis?: string
}

type Row = Record<string, string>

function parse(raw: string, columns: ListColumn[], mainKey: string): Row[] {
  if (!raw.trim()) return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.map((r: unknown) => {
        const obj = (r ?? {}) as Record<string, unknown>
        return Object.fromEntries(columns.map(c => [c.key, typeof obj[c.key] === 'string' ? obj[c.key] as string : '']))
      })
    }
  } catch { /* texto livre de antes da lista existir */ }
  // Valor antigo em texto livre vai pra coluna principal, pra não sumir.
  return [{ ...Object.fromEntries(columns.map(c => [c.key, ''])), [mainKey]: raw.trim() }]
}

function idade(dataNascimento: string): string {
  const nasc = new Date(`${dataNascimento}T00:00:00`)
  if (Number.isNaN(nasc.getTime())) return ''
  const hoje = new Date()
  let meses = (hoje.getFullYear() - nasc.getFullYear()) * 12 + (hoje.getMonth() - nasc.getMonth())
  if (hoje.getDate() < nasc.getDate()) meses--
  if (meses < 0) return ''
  if (meses < 12) return meses === 1 ? '1 mês' : `${meses} meses`
  const anos = Math.floor(meses / 12)
  return anos === 1 ? '1 ano' : `${anos} anos`
}

export function ListFieldEditor({ name, defaultValue, inputClassName, columns, itemLabel, addLabel, emptyText }: {
  name: string
  defaultValue: string
  inputClassName: string
  /** A primeira coluna é a principal: linha sem ela preenchida é descartada. */
  columns: ListColumn[]
  itemLabel: string
  addLabel: string
  emptyText: string
}) {
  const mainKey = columns[0].key
  const [rows, setRows] = useState<Row[]>(() => parse(defaultValue, columns, mainKey))

  const update = (i: number, key: string, value: string) =>
    setRows(prev => prev.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)))

  const filled = rows
    .filter(r => r[mainKey]?.trim())
    .map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.trim()])))
  const serialized = filled.length ? JSON.stringify(filled) : ''
  const today = new Date().toISOString().slice(0, 10)

  return (
    <div className="space-y-2">
      {rows.length === 0 && <p className="text-sm text-gray-400">{emptyText}</p>}
      {rows.map((row, i) => (
        <div key={i} className="rounded-xl border border-gray-200 bg-gray-50/60 p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-gray-500">{itemLabel} {i + 1}</span>
            <button type="button" onClick={() => setRows(prev => prev.filter((_, idx) => idx !== i))}
              className="text-xs text-gray-400 hover:text-red-600">
              Remover
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {columns.map(col => {
              const value = row[col.key] ?? ''
              const age = col.showAge && value ? idade(value) : ''
              return (
                <div key={col.key} style={{ flex: `${col.grow ?? 1} 1 ${col.basis ?? '9rem'}` }} className="min-w-0">
                  <label className="block text-[11px] text-gray-500 mb-0.5">
                    {col.label}{age ? ` · ${age}` : ''}
                  </label>
                  {col.type === 'select' ? (
                    <select value={value} onChange={e => update(i, col.key, e.target.value)} className={inputClassName}>
                      <option value="">—</option>
                      {col.options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      {value && !col.options?.some(o => o.value === value) && <option value={value}>{value}</option>}
                    </select>
                  ) : col.type === 'date' ? (
                    <input type="date" value={value} max={col.showAge ? today : undefined}
                      onChange={e => update(i, col.key, e.target.value)} className={inputClassName} />
                  ) : (
                    <input type="text" value={value} placeholder={col.placeholder}
                      onChange={e => update(i, col.key, e.target.value)} className={inputClassName} />
                  )}
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <button type="button"
        onClick={() => setRows(prev => [...prev, Object.fromEntries(columns.map(c => [c.key, '']))])}
        className="text-xs font-semibold text-gray-600 hover:text-gray-900">
        {addLabel}
      </button>
      <input type="hidden" name={name} value={serialized} readOnly />
    </div>
  )
}

export const CHILDREN_COLUMNS: ListColumn[] = [
  { key: 'nome', label: 'Nome', grow: 3, basis: '14rem' },
  { key: 'sexo', label: 'Sexo', type: 'select', basis: '7rem', options: [{ value: 'M', label: 'Masculino' }, { value: 'F', label: 'Feminino' }] },
  { key: 'data_nascimento', label: 'Nascimento', type: 'date', showAge: true, basis: '10rem' },
]

export const LANGUAGE_COLUMNS: ListColumn[] = [
  { key: 'idioma', label: 'Idioma', grow: 2, basis: '12rem' },
  {
    key: 'fluencia', label: 'Fluência', type: 'select', basis: '9rem', options: [
      { value: 'nativo', label: 'Nativo' }, { value: 'basico', label: 'Básico' }, { value: 'intermediario', label: 'Intermediário' },
      { value: 'avancado', label: 'Avançado' }, { value: 'fluente', label: 'Fluente' },
    ],
  },
]

export const INSTITUTION_SCHOOL_COLUMNS: ListColumn[] = [
  { key: 'escola', label: 'Curso / escola', grow: 3, basis: '14rem' },
  { key: 'base', label: 'Base / local', basis: '9rem' },
  { key: 'pais', label: 'País', basis: '7rem' },
  { key: 'mesAno', label: 'Conclusão', placeholder: 'MM/AAAA', basis: '6rem' },
]

export const HISTORICO_COLUMNS: ListColumn[] = [
  { key: 'qual', label: 'Escola / projeto', grow: 3, basis: '14rem' },
  { key: 'org', label: 'Organização / base', grow: 2, basis: '10rem' },
  { key: 'duracao', label: 'Duração', basis: '7rem' },
  { key: 'quando', label: 'Quando', basis: '7rem' },
  { key: 'lider_nome', label: 'Líder responsável', grow: 2, basis: '10rem' },
  { key: 'lider_email', label: 'E-mail do líder', grow: 2, basis: '10rem' },
  { key: 'lider_tel', label: 'Telefone do líder', basis: '9rem' },
]
