'use client'

import {
  REQUEST_KIND_LABEL, REQUEST_KIND_HELP, LEAVE_MAX_MONTHS, maxLeaveEnd, todayIso, fmtIsoDate, isLeaveKind,
  type RequestKind,
} from '@/lib/staff/leavePolicy'

export type KindValue = { kind: RequestKind; endsOn: string; keepRoom: boolean }

export function defaultKindValue(kind: RequestKind = 'definitivo', endsOn?: string | null, keepRoom?: boolean | null): KindValue {
  return { kind, endsOn: endsOn ?? maxLeaveEnd(), keepRoom: keepRoom ?? true }
}

/** Campos do pedido como FormData (pra quem monta o envio na mão). */
export function appendKind(fd: FormData, v: KindValue) {
  fd.set('kind', v.kind)
  if (isLeaveKind(v.kind)) {
    fd.set('leave_ends_on', v.endsOn)
    if (v.kind === 'afastamento') fd.set('keep_room', v.keepRoom ? 'sim' : 'nao')
  }
}

const KINDS: RequestKind[] = ['definitivo', 'desligamento_temporario', 'afastamento']

const chip = (on: boolean) =>
  `cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${on ? 'border-red-300 bg-red-50 text-red-700' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`

// Tipo do pedido de saída (desligamento / desligamento temporário /
// afastamento), até quando e se o quarto fica — usado no formulário do
// obreiro, no "Iniciar" do líder e na conclusão do DH. Os inputs escondidos
// mandam tudo junto quando está dentro de um <form>.
export function LeaveKindFields({ value, onChange, fixedKind = false, maxFrom }: {
  value: KindValue
  onChange: (v: KindValue) => void
  /** Tipo já decidido (ex.: o líder iniciou): mostra, mas não deixa trocar. */
  fixedKind?: boolean
  /** Base da data máxima (padrão: hoje). */
  maxFrom?: string
}) {
  const max = maxLeaveEnd(maxFrom)
  return (
    <div className="space-y-3">
      <input type="hidden" name="kind" value={value.kind} />
      {fixedKind ? (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
          <p className="text-sm font-semibold text-gray-900">{REQUEST_KIND_LABEL[value.kind]}</p>
          <p className="mt-0.5 text-xs text-gray-500">{REQUEST_KIND_HELP[value.kind]}</p>
        </div>
      ) : (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-gray-600">O que vai acontecer? *</p>
          {KINDS.map(k => (
            <label key={k} className={`flex cursor-pointer gap-2.5 rounded-lg border p-3 transition-colors ${value.kind === k ? 'border-red-300 bg-red-50/60' : 'border-gray-200 hover:bg-gray-50'}`}>
              <input type="radio" name="kind_pick" checked={value.kind === k} onChange={() => onChange({ ...value, kind: k })} className="mt-0.5" />
              <span>
                <span className="block text-sm font-semibold text-gray-900">{REQUEST_KIND_LABEL[k]}</span>
                <span className="block text-xs text-gray-500">{REQUEST_KIND_HELP[k]}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      {isLeaveKind(value.kind) && (
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">Até quando? *</label>
          <input type="date" name="leave_ends_on" required min={todayIso()} max={max} value={value.endsOn}
            onChange={e => onChange({ ...value, endsOn: e.target.value })}
            className="rounded-lg border border-gray-200 px-3 py-2 text-sm" />
          <p className="mt-1 text-xs text-gray-400">Até {LEAVE_MAX_MONTHS} meses — no máximo {fmtIsoDate(max)}.</p>
        </div>
      )}
      {value.kind === 'afastamento' && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-gray-600">Manter o quarto na hospedagem durante o afastamento?</p>
          <input type="hidden" name="keep_room" value={value.keepRoom ? 'sim' : 'nao'} />
          <div className="flex gap-1.5">
            {([[true, 'Sim, manter'], [false, 'Não, pode liberar']] as const).map(([v, l]) => (
              <button key={l} type="button" onClick={() => onChange({ ...value, keepRoom: v })} className={chip(value.keepRoom === v)}>{l}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
