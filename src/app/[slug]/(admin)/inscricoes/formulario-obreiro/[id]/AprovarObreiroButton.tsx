'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, AlertTriangle } from 'lucide-react'
import type { ObreiroPendencia } from '@/lib/staff/obreiroPendencias'
import { Modal } from '@/components/ui/Modal'
import type { PersonFinanceSummary } from '@/lib/finance/personFinanceStatus'
import type { CreatedAccess } from '../../../pessoas/[personId]/acesso/actions'
import { FinalizarObreiroForm } from '../../FinalizarObreiroForm'

// Atalho de aprovação no topo da candidatura (só DH, só quando a única etapa
// que falta é "Aprovado"). Antes de abrir o formulário de acesso, pergunta se
// as informações já foram conferidas — "Revisar informações" fecha e leva ao
// começo do formulário. Com pendência (antecedentes, pastor, hospitalidade…),
// exige uma justificativa por pendência, que o servidor registra no
// histórico de avanços manuais (quem aprovou sem respeitar a etapa e por quê).
export function AprovarObreiroButton({ item, orgId, pendencias, manualAdvances, reviewTargetId, autoOpen, finalizarObreiro, addPhoneAction, markSentAction }: {
  item: { id: string; personId: string; ministryId: string | null; nome: string; email: string | null; financeSummary: PersonFinanceSummary | null }
  orgId: string
  /** prefill: justificativa do avanço manual da mesma etapa, se houver. */
  pendencias: (ObreiroPendencia & { prefill?: string })[]
  manualAdvances: number
  reviewTargetId: string
  /** ?aprovar=1 — vindo do botão de aprovar do card em /inscricoes. */
  autoOpen?: boolean
  finalizarObreiro: (formData: FormData) => Promise<{ error: string } | CreatedAccess>
  addPhoneAction: (formData: FormData) => Promise<{ error: string } | { ok: true; phone: string }>
  markSentAction: (orgUserId: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<'confirm' | 'form'>('confirm')
  const [justificativas, setJustificativas] = useState<Record<string, string>>(
    () => Object.fromEntries(pendencias.map(p => [p.key, p.prefill ?? ''])),
  )
  const missing = pendencias.filter(p => !justificativas[p.key]?.trim())
  useEffect(() => { if (autoOpen) setOpen(true) }, [autoOpen])

  function goTo(sectionId: string) {
    close()
    const el = document.getElementById(sectionId)
    if (el instanceof HTMLDetailsElement) el.open = true
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function close() {
    setOpen(false)
    setStep('confirm')
  }

  function revisar() {
    close()
    document.getElementById(reviewTargetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-green-700">
        <CheckCircle2 className="size-4" /> Aprovar
      </button>
      <Modal open={open} onClose={close} title={step === 'confirm' ? 'Aprovar obreiro?' : 'Criar acesso e aprovar'} subtitle={item.nome}>
        <div className="space-y-3 p-5">
          {step === 'confirm' ? (
            <>
              <p className="text-sm text-gray-700">
                Tem certeza? Já verificou todas as informações do formulário, as referências e os antecedentes?
              </p>
              <p className="text-xs text-gray-500">
                Ao aprovar, {item.nome.split(' ')[0]} passa a ser obreiro, ganha acesso à plataforma e recebe o e-mail de aprovação.
              </p>
              {pendencias.length > 0 && (
                <div className="space-y-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                    <AlertTriangle className="size-3.5" />
                    {pendencias.length === 1 ? 'Há 1 pendência' : `Há ${pendencias.length} pendências`} — para aprovar mesmo assim, justifique cada uma. Fica registrado quem aprovou e por quê.
                  </p>
                  {pendencias.map(p => (
                    <div key={p.key}>
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-xs text-amber-900"><strong>{p.title}</strong> — {p.detail}</p>
                        <button type="button" onClick={() => goTo(p.sectionId)} className="shrink-0 text-[11px] font-semibold text-amber-800 underline">ver</button>
                      </div>
                      <textarea rows={2} value={justificativas[p.key] ?? ''}
                        onChange={e => setJustificativas(j => ({ ...j, [p.key]: e.target.value }))}
                        placeholder={`Estou aprovando sem ${p.title.toLowerCase()} porque…`}
                        className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-amber-300" />
                    </div>
                  ))}
                </div>
              )}
              {manualAdvances > 0 && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {manualAdvances === 1 ? '1 etapa foi avançada' : `${manualAdvances} etapas foram avançadas`} manualmente — confira as justificativas em &ldquo;Avanços manuais&rdquo;.
                </p>
              )}
              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button type="button" onClick={revisar}
                  className="flex-1 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50">
                  Revisar informações
                </button>
                <button type="button" onClick={() => setStep('form')} disabled={missing.length > 0}
                  className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50 ${pendencias.length > 0 ? 'bg-amber-600 hover:bg-amber-700' : 'bg-green-600 hover:bg-green-700'}`}>
                  {pendencias.length > 0 ? 'Aprovar mesmo assim' : 'Sim, já verifiquei'}
                </button>
              </div>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setStep('confirm')} className="text-xs text-gray-400 hover:text-gray-600">← Voltar</button>
              <FinalizarObreiroForm
                item={item}
                orgId={orgId}
                bgConcern={false}
                bgPending={false}
                extraFields={Object.fromEntries(pendencias.map(p => [`justificativa_${p.key}`, justificativas[p.key]?.trim() ?? '']))}
                finalizarObreiro={finalizarObreiro}
                addPhoneAction={addPhoneAction}
                markSentAction={markSentAction}
              />
            </>
          )}
        </div>
      </Modal>
    </>
  )
}
