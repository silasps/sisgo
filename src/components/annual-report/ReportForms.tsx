'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { SubmitButton } from '@/components/ui/SubmitButton'
import {
  openAnnualReport, updateAnnualReport, remindPendingUnits, addReportSection, addReportItem, renameReportSection,
  type ReportActionState,
} from '@/lib/annual-report/actions'
import type { ExtraQuestion, SectionKind } from '@/lib/annual-report/data'

const input = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-400'
const label = 'block text-xs font-medium text-gray-500 mb-1'
const primary = 'px-4 py-2 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg'

function Feedback({ state }: { state: ReportActionState }) {
  if (state?.error) return <p className="text-sm text-red-600">{state.error}</p>
  if (state?.message) return <p className="text-sm text-emerald-700">{state.message}</p>
  return null
}

/** Fecha o <details> e limpa o form quando a action dá certo. */
function useCloseOnOk(state: ReportActionState) {
  const formRef = useRef<HTMLFormElement>(null)
  const detailsRef = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (!state?.ok) return
    formRef.current?.reset()
    if (detailsRef.current) detailsRef.current.open = false
  }, [state])
  return { formRef, detailsRef }
}

// ── Perguntas extras da base ─────────────────────────────────────────────

function QuestionsEditor({ initial }: { initial: ExtraQuestion[] }) {
  const [list, setList] = useState<ExtraQuestion[]>(initial)
  const update = (i: number, patch: Partial<ExtraQuestion>) => setList(l => l.map((q, k) => k === i ? { ...q, ...patch } : q))
  return (
    <div className="space-y-2">
      <input type="hidden" name="questions" value={JSON.stringify(list)} />
      <p className={label}>Perguntas extras para os líderes (opcional)</p>
      {list.map((q, i) => (
        <div key={q.id} className="flex flex-wrap gap-2 items-center">
          <input value={q.label} onChange={e => update(i, { label: e.target.value })} placeholder="Ex.: Quantas igrejas parceiras vocês visitaram?"
            className={`${input} flex-1 min-w-[14rem]`} />
          <select value={q.type} onChange={e => update(i, { type: e.target.value as ExtraQuestion['type'] })} className={`${input} w-auto`}>
            <option value="texto">Resposta em texto</option>
            <option value="numero">Resposta em número</option>
          </select>
          <select value={q.scope} onChange={e => update(i, { scope: e.target.value as ExtraQuestion['scope'] })} className={`${input} w-auto`}>
            <option value="todas">Todas as unidades</option>
            <option value="escolas">Só escolas</option>
            <option value="ministerios">Só ministérios</option>
          </select>
          <button type="button" onClick={() => setList(l => l.filter((_, k) => k !== i))} className="text-xs text-red-600 hover:text-red-700">Remover</button>
        </div>
      ))}
      <button type="button" className="text-sm text-brand-600 hover:text-brand-800 font-medium"
        onClick={() => setList(l => [...l, { id: crypto.randomUUID().slice(0, 8), label: '', type: 'texto', scope: 'todas' }])}>
        + Pergunta
      </button>
    </div>
  )
}

// ── Abrir / configurar o fechamento ──────────────────────────────────────

export function OpenReportForm({ slug, year, defaultDeadline }: { slug: string; year: number; defaultDeadline: string }) {
  const [state, send] = useActionState<ReportActionState, FormData>(openAnnualReport.bind(null, slug), null)
  return (
    <form action={send} className="space-y-3">
      <input type="hidden" name="year" value={year} />
      <div className="grid sm:grid-cols-3 gap-3">
        <div>
          <label className={label}>Período de</label>
          <input type="date" name="period_start" required defaultValue={`${year}-01-01`} className={input} />
        </div>
        <div>
          <label className={label}>até</label>
          <input type="date" name="period_end" required defaultValue={`${year}-12-31`} className={input} />
        </div>
        <div>
          <label className={label}>Prazo para os líderes</label>
          <input type="date" name="deadline" required defaultValue={defaultDeadline} className={input} />
        </div>
      </div>
      <QuestionsEditor initial={[]} />
      <Feedback state={state} />
      <SubmitButton className={primary} pendingText="Abrindo e avisando os líderes…">Abrir o balanço de {year} e avisar os líderes</SubmitButton>
    </form>
  )
}

export function ReportSettingsForm({ slug, reportId, periodStart, periodEnd, deadline, questions }: {
  slug: string; reportId: string; periodStart: string; periodEnd: string; deadline: string; questions: ExtraQuestion[]
}) {
  const [state, send] = useActionState<ReportActionState, FormData>(updateAnnualReport.bind(null, slug), null)
  return (
    <form action={send} className="space-y-3 mt-3">
      <input type="hidden" name="report_id" value={reportId} />
      <div className="grid sm:grid-cols-3 gap-3">
        <div><label className={label}>Período de</label><input type="date" name="period_start" required defaultValue={periodStart} className={input} /></div>
        <div><label className={label}>até</label><input type="date" name="period_end" required defaultValue={periodEnd} className={input} /></div>
        <div><label className={label}>Prazo</label><input type="date" name="deadline" required defaultValue={deadline} className={input} /></div>
      </div>
      <QuestionsEditor initial={questions} />
      <Feedback state={state} />
      <SubmitButton className={primary}>Salvar</SubmitButton>
    </form>
  )
}

export function RemindForm({ slug, reportId, pendingCount }: { slug: string; reportId: string; pendingCount: number }) {
  const [state, send] = useActionState<ReportActionState, FormData>(remindPendingUnits.bind(null, slug), null)
  return (
    <form action={send} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="report_id" value={reportId} />
      <SubmitButton disabled={pendingCount === 0} pendingText="Cobrando…"
        className="px-3 py-1.5 text-sm font-medium rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 disabled:opacity-50">
        Cobrar pendentes ({pendingCount})
      </SubmitButton>
      <Feedback state={state} />
    </form>
  )
}

// ── Seções e dados ───────────────────────────────────────────────────────

export function AddSectionForm({ slug, reportId }: { slug: string; reportId: string }) {
  const [state, send] = useActionState<ReportActionState, FormData>(addReportSection.bind(null, slug), null)
  const { formRef, detailsRef } = useCloseOnOk(state)
  return (
    <details ref={detailsRef} className="bg-white rounded-xl border border-dashed border-gray-300 p-4">
      <summary className="cursor-pointer text-sm font-medium text-brand-600 hover:text-brand-800 list-none">+ Nova seção</summary>
      <form ref={formRef} action={send} className="mt-3 grid sm:grid-cols-[1fr_auto_auto] gap-2 items-end">
        <input type="hidden" name="report_id" value={reportId} />
        <div>
          <label className={label}>Título</label>
          <input name="title" required placeholder="Ex.: Pioneirismo 2026, Mensagem final" className={input} />
        </div>
        <div>
          <label className={label}>Tipo</label>
          <select name="kind" defaultValue="numeros" className={input}>
            <option value="numeros">Números em destaque</option>
            <option value="lista">Lista</option>
            <option value="texto">Texto</option>
          </select>
        </div>
        <SubmitButton className={primary}>Criar seção</SubmitButton>
        <div className="sm:col-span-3"><Feedback state={state} /></div>
      </form>
    </details>
  )
}

export function AddItemForm({ slug, sectionId, kind }: { slug: string; sectionId: string; kind: SectionKind }) {
  const [state, send] = useActionState<ReportActionState, FormData>(addReportItem.bind(null, slug), null)
  const { formRef, detailsRef } = useCloseOnOk(state)
  return (
    <details ref={detailsRef} className="print:hidden" data-no-print>
      <summary className="cursor-pointer text-xs font-medium text-brand-600 hover:text-brand-800 list-none">+ Dado</summary>
      <form ref={formRef} action={send} className="mt-2 p-3 rounded-lg border border-gray-200 bg-gray-50/60 space-y-2">
        <input type="hidden" name="section_id" value={sectionId} />
        {kind === 'numeros' && (
          <div className="grid grid-cols-[1fr_5rem] gap-2">
            <input name="value" inputMode="decimal" placeholder="Número (ex.: 207) — opcional" className={input} />
            <input name="value_suffix" placeholder="+" maxLength={10} className={input} aria-label="Depois do número (ex.: +)" />
          </div>
        )}
        <input name="label" required className={input}
          placeholder={kind === 'numeros' ? 'Texto (ex.: Pessoas no impacto de Carnaval, Formission)' : kind === 'lista' ? 'Item (ex.: Maués)' : 'Texto'} />
        <input name="detail" className={input} placeholder="Detalhe (opcional, ex.: Novidade da base em 2026)" />
        <Feedback state={state} />
        <SubmitButton className="px-3 py-1.5 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg">Adicionar</SubmitButton>
      </form>
    </details>
  )
}

export function RenameSectionForm({ slug, sectionId, title }: { slug: string; sectionId: string; title: string }) {
  const [state, send] = useActionState<ReportActionState, FormData>(renameReportSection.bind(null, slug), null)
  const { detailsRef } = useCloseOnOk(state)
  return (
    <details ref={detailsRef} className="print:hidden" data-no-print>
      <summary className="cursor-pointer text-xs text-gray-500 hover:text-gray-800 list-none">Renomear</summary>
      <form action={send} className="mt-2 flex gap-2">
        <input type="hidden" name="section_id" value={sectionId} />
        <input name="title" required defaultValue={title} className={input} />
        <SubmitButton className="px-3 py-1.5 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg">Salvar</SubmitButton>
      </form>
      <Feedback state={state} />
    </details>
  )
}
