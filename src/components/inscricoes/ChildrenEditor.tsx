'use client'

import { ListFieldEditor, CHILDREN_COLUMNS } from './ListFieldEditor'

// filhos_dados é gravado como JSON ([{nome, sexo, data_nascimento}]).
export function ChildrenEditor({ name, defaultValue, inputClassName }: {
  name: string
  defaultValue: string
  inputClassName: string
}) {
  return (
    <ListFieldEditor name={name} defaultValue={defaultValue} inputClassName={inputClassName}
      columns={CHILDREN_COLUMNS} itemLabel="Filho" addLabel="+ Adicionar filho" emptyText="Nenhum filho informado." />
  )
}
