'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { StaffLeave } from '@/lib/staff/leave'
import { fmtIsoDate, maxLeaveEnd, todayIso, LEAVE_MAX_MONTHS } from '@/lib/staff/leavePolicy'
import { registrarRetorno, prorrogarAfastamento, desligarDuranteAfastamento } from '@/lib/staff/leaveActions'

// Afastamento / desligamento temporário em curso, na aba Acesso (DH):
// registrar o retorno, prorrogar o afastamento (até 3 meses por vez) ou
// encerrar com desligamento definitivo.
export function LeaveManageCard({ orgId, slug, personId, fullName, leave, canDecide }: {
  orgId: string
  slug: string
  personId: string
  fullName: string
  leave: StaffLeave
  canDecide: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState<'retorno' | 'prorrogar' | 'desligar' | null>(null)
  const [mode, setMode] = useState<'prorrogar' | 'desligar' | null>(null)
  const extendBase = leave.endsOn > todayIso() ? leave.endsOn : todayIso()
  const [newEnd, setNewEnd] = useState(maxLeaveEnd(extendBase))
  const [reason, setReason] = useState('')
  const isTemp = leave.kind === 'desligamento_temporario'
  const expired = leave.status === 'vencido'

  function run(which: 'retorno' | 'prorrogar' | 'desligar') {
    setBusy(which)
    start(async () => {
      if (which === 'desligar') {
        const res = await desligarDuranteAfastamento(orgId, slug, personId, leave.id, reason)
        if ('error' in res) { toast.error(res.error); setBusy(null); return }
        router.push(`/${slug}/pessoas/${personId}/desligamento/${res.terminationId}`)
        return
      }
      const res = which === 'retorno'
        ? await registrarRetorno(orgId, slug, personId, leave.id)
        : await prorrogarAfastamento(orgId, slug, personId, leave.id, newEnd)
      setBusy(null)
      if ('error' in res) { toast.error(res.error); return }
      toast.success(which === 'retorno' ? 'Retorno registrado.' : 'Afastamento prorrogado.')
      setMode(null)
      router.refresh()
    })
  }

  const daysText = expired
    ? `venceu em ${fmtIsoDate(leave.endsOn)}`
    : leave.daysLeft === 0 ? 'termina hoje' : leave.daysLeft === 1 ? 'termina amanhã' : `faltam ${leave.daysLeft} dias`

  return (
    <div className={`space-y-3 rounded-xl border bg-white p-5 ${expired ? 'border-red-200' : isTemp ? 'border-orange-200' : 'border-amber-200'}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900">{leave.kindLabel}</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${expired ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>
          {leave.statusLabel}
        </span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-gray-400">Período</dt>
        <dd className="text-gray-900">{fmtIsoDate(leave.startsOn)} a {fmtIsoDate(leave.endsOn)} · <span className={expired ? 'font-semibold text-red-700' : 'text-gray-600'}>{daysText}</span></dd>
        {leave.reasonLabel && (<><dt className="text-gray-400">Motivo</dt><dd className="text-gray-900">{leave.reasonLabel}</dd></>)}
        {isTemp && leave.unitsLabel && (<><dt className="text-gray-400">Servia em</dt><dd className="text-gray-900">{leave.unitsLabel}</dd></>)}
        {!isTemp && (<><dt className="text-gray-400">Quarto</dt><dd className="text-gray-900">{leave.keepRoom ? 'Mantido' : 'Liberado'}</dd></>)}
        {leave.extensionsCount > 0 && (<><dt className="text-gray-400">Prorrogações</dt><dd className="text-gray-900">{leave.extensionsCount}</dd></>)}
      </dl>
      <p className="text-xs text-gray-500">
        {isTemp
          ? 'Sem taxa de ligação, sem os termos de obreiro ligado e com login só para consulta. Registrando o retorno no prazo, voltam a função, as unidades e a liderança (o quarto é realocado em Hospedagem). Sem retorno até o fim do prazo, vira desligamento definitivo automaticamente.'
          : expired
          ? `O prazo venceu. Registre o retorno, prorrogue (até ${LEAVE_MAX_MONTHS} meses) ou encerre com desligamento.`
          : 'Continua ligado: taxa de ligação, acesso, termos, equipe e liderança seguem como estão.'}
      </p>

      {canDecide && (
        <div className="flex flex-wrap gap-2">
          <ConfirmDialog variant="warning" confirmLabel="Registrar retorno" onConfirm={() => run('retorno')}
            message={isTemp
              ? `Registrar o retorno de ${fullName}? Voltam o acesso completo, a função, as unidades e a liderança que tinha. O quarto precisa ser realocado em Hospedagem.`
              : `Registrar o retorno de ${fullName} do afastamento?`}>
            <button type="button" disabled={pending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50">
              {busy === 'retorno' && <Loader2 className="size-3.5 animate-spin" />}
              {busy === 'retorno' ? 'Registrando…' : 'Registrar retorno'}
            </button>
          </ConfirmDialog>
          {!isTemp && (
            <>
              <button type="button" disabled={pending} onClick={() => setMode(mode === 'prorrogar' ? null : 'prorrogar')}
                className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                Prorrogar
              </button>
              <button type="button" disabled={pending} onClick={() => setMode(mode === 'desligar' ? null : 'desligar')}
                className="rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
                Desligar definitivamente
              </button>
            </>
          )}
        </div>
      )}

      {mode === 'prorrogar' && (
        <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <label className="block text-xs font-medium text-gray-600">Novo fim do afastamento</label>
          <input type="date" value={newEnd} min={leave.endsOn} max={maxLeaveEnd(extendBase)} onChange={e => setNewEnd(e.target.value)}
            className="rounded-lg border border-gray-200 px-3 py-2 text-sm" />
          <p className="text-xs text-gray-400">Até {LEAVE_MAX_MONTHS} meses a partir de {fmtIsoDate(extendBase)} — no máximo {fmtIsoDate(maxLeaveEnd(extendBase))}.</p>
          <button type="button" disabled={pending || !newEnd} onClick={() => run('prorrogar')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
            {busy === 'prorrogar' && <Loader2 className="size-3.5 animate-spin" />}
            {busy === 'prorrogar' ? 'Salvando…' : 'Prorrogar'}
          </button>
        </div>
      )}

      {mode === 'desligar' && (
        <div className="space-y-2 rounded-lg border border-red-100 bg-red-50/50 p-3">
          <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} placeholder="Observação do DH (opcional, vai no termo)"
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-200" />
          <ConfirmDialog variant="danger" confirmLabel="Desligar" onConfirm={() => run('desligar')}
            message={`Encerrar o afastamento de ${fullName} com desligamento definitivo? O acesso é encerrado, a pessoa sai das escolas/ministérios e da hospedagem, e um termo é gerado.`}>
            <button type="button" disabled={pending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
              {busy === 'desligar' && <Loader2 className="size-3.5 animate-spin" />}
              {busy === 'desligar' ? 'Desligando…' : 'Desligar definitivamente'}
            </button>
          </ConfirmDialog>
        </div>
      )}
    </div>
  )
}
