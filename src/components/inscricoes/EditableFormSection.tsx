'use client'

import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { SectionCard } from '@/components/inscricoes/SectionCard'
import { SubmitButton } from '@/components/ui/SubmitButton'
import {
  ListFieldEditor, CHILDREN_COLUMNS, LANGUAGE_COLUMNS, INSTITUTION_SCHOOL_COLUMNS, HISTORICO_COLUMNS, type ListColumn,
} from '@/components/inscricoes/ListFieldEditor'

export type EditableField = {
  key: string
  label: string
  /** textarea/warning = texto longo; children/languages/institution_schools/historico_lista = lista; date_anos = data. */
  type?: string
  options?: { value: string; label: string }[]
  input?: 'date' | 'time'
  value: string
}

const ACCENT = {
  amber: {
    input: 'focus:ring-amber-400',
    pencil: 'hover:bg-amber-50 hover:text-amber-700',
    editing: 'text-amber-700',
    save: 'bg-amber-600 hover:bg-amber-700',
  },
  indigo: {
    input: 'focus:ring-indigo-400',
    pencil: 'hover:bg-indigo-50 hover:text-indigo-700',
    editing: 'text-indigo-700',
    save: 'bg-indigo-600 hover:bg-indigo-700',
  },
} as const

const LISTS: Record<string, { columns: ListColumn[]; item: string; add: string; empty: string }> = {
  children: { columns: CHILDREN_COLUMNS, item: 'Filho', add: '+ Adicionar filho', empty: 'Nenhum filho informado.' },
  languages: { columns: LANGUAGE_COLUMNS, item: 'Idioma', add: '+ Adicionar idioma', empty: 'Nenhum idioma informado.' },
  institution_schools: { columns: INSTITUTION_SCHOOL_COLUMNS, item: 'Curso', add: '+ Adicionar curso', empty: 'Nenhum curso informado.' },
  historico_lista: { columns: HISTORICO_COLUMNS, item: 'Experiência', add: '+ Adicionar experiência', empty: 'Nenhuma experiência informada.' },
}

const WIDE_TYPES = new Set(['textarea', 'warning', ...Object.keys(LISTS)])

// Seção de formulário de inscrição com o lápis no cabeçalho (só pra quem pode
// editar): clicou, os campos daquela seção viram inputs ali mesmo, com
// Salvar/Cancelar — sem sair da tela.
export function EditableFormSection({ id, title, canEdit, fields, save, accent = 'amber', stickyTop, children }: {
  id: string
  title: string
  canEdit: boolean
  fields: EditableField[]
  save: (fd: FormData) => Promise<{ error?: string }>
  accent?: keyof typeof ACCENT
  stickyTop?: number
  children: React.ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const colors = ACCENT[accent]
  const inputCls = `w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 ${colors.input}`

  function startEditing() {
    const details = document.getElementById(id) as HTMLDetailsElement | null
    if (details) details.open = true
    setError(null)
    setEditing(true)
  }

  async function submit(fd: FormData) {
    setError(null)
    const result = await save(fd)
    if (result?.error) setError(result.error)
    else setEditing(false)
  }

  const headerAction = !canEdit ? null : editing ? (
    <span className={`text-xs font-medium ${colors.editing}`}>Editando…</span>
  ) : (
    <button type="button" onClick={startEditing} title={`Editar ${title.toLowerCase()}`}
      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-gray-500 transition-colors ${colors.pencil}`}>
      <Pencil className="size-3.5" /> Editar
    </button>
  )

  return (
    <SectionCard id={id} title={title} headerAction={headerAction} stickyTop={stickyTop}>
      {!editing ? children : (
        <form action={submit} className="pt-4 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            {fields.map(field => (
              <div key={field.key} className={WIDE_TYPES.has(field.type ?? '') ? 'sm:col-span-2' : ''}>
                <label className="block text-xs font-medium text-gray-500 mb-1">{field.label}</label>
                <FieldInput field={field} inputCls={inputCls} />
              </div>
            ))}
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)}
              className="px-4 py-2 text-sm font-medium text-gray-600 rounded-lg hover:bg-gray-100 transition-colors">
              Cancelar
            </button>
            <SubmitButton className={`px-4 py-2 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors ${colors.save}`}>
              Salvar
            </SubmitButton>
          </div>
        </form>
      )}
    </SectionCard>
  )
}

function FieldInput({ field, inputCls }: { field: EditableField; inputCls: string }) {
  const name = field.key
  const list = field.type ? LISTS[field.type] : undefined
  if (list) {
    return <ListFieldEditor name={name} defaultValue={field.value} inputClassName={inputCls} columns={list.columns}
      itemLabel={list.item} addLabel={list.add} emptyText={list.empty} />
  }
  if (field.type === 'textarea' || field.type === 'warning') {
    return <textarea name={name} defaultValue={field.value} rows={3} className={inputCls} />
  }
  if (field.options) {
    return (
      <select name={name} defaultValue={field.value} className={inputCls}>
        <option value="">—</option>
        {field.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        {/* Valor gravado fora da lista: sem ele o select cairia em "—" e salvar apagaria o dado. */}
        {field.value && !field.options.some(o => o.value === field.value) && <option value={field.value}>{field.value}</option>}
      </select>
    )
  }
  if (field.input === 'date' || field.type === 'date_anos') {
    // Data fora do formato AAAA-MM-DD (texto antigo) fica em campo de texto pra não ser apagada.
    const isIsoDate = !field.value || /^\d{4}-\d{2}-\d{2}$/.test(field.value)
    return <input type={isIsoDate ? 'date' : 'text'} name={name} defaultValue={field.value} className={inputCls} />
  }
  if (field.input === 'time') {
    const isTime = !field.value || /^\d{2}:\d{2}$/.test(field.value)
    return <input type={isTime ? 'time' : 'text'} name={name} defaultValue={field.value} className={inputCls} />
  }
  return <input type="text" name={name} defaultValue={field.value} className={inputCls} />
}
