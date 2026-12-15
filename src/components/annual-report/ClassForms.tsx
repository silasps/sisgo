'use client'

import { useActionState, useEffect, useRef } from 'react'
import { SubmitButton } from '@/components/ui/SubmitButton'
import { saveClassCount, addLegacyClass, type ReportActionState } from '@/lib/annual-report/actions'

const input = 'px-2 py-1.5 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-400'

/** Nº de alunos informado pelo líder (vazio = vale o nº de matrículas). */
export function ClassCountForm({ slug, schoolId, classId, reported }: { slug: string; schoolId: string; classId: string; reported: number | null }) {
  const [state, send] = useActionState<ReportActionState, FormData>(saveClassCount.bind(null, slug, schoolId), null)
  return (
    <form action={send} className="flex items-center gap-2">
      <input type="hidden" name="class_id" value={classId} />
      <input name="reported_student_count" inputMode="numeric" defaultValue={reported ?? ''} placeholder="—"
        aria-label="Nº de alunos informado" className={`${input} w-20 text-right`} />
      <SubmitButton className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-50">
        Salvar
      </SubmitButton>
      {state?.error && <span className="text-xs text-red-600">{state.error}</span>}
      {state?.ok && <span className="text-xs text-emerald-600">✓</span>}
    </form>
  )
}

/** Turma que aconteceu sem passar pelo sistema: entra só para o balanço. */
export function LegacyClassForm({ slug, schoolId }: { slug: string; schoolId: string }) {
  const [state, send] = useActionState<ReportActionState, FormData>(addLegacyClass.bind(null, slug, schoolId), null)
  const formRef = useRef<HTMLFormElement>(null)
  const detailsRef = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (!state?.ok) return
    formRef.current?.reset()
    if (detailsRef.current) detailsRef.current.open = false
  }, [state])
  return (
    <details ref={detailsRef}>
      <summary className="cursor-pointer text-sm text-brand-600 hover:text-brand-800 font-medium list-none">+ Turma que não está no sistema</summary>
      <form ref={formRef} action={send} className="mt-2 p-3 rounded-lg border border-gray-200 bg-gray-50/60 space-y-2">
        <p className="text-xs text-gray-500">Para turmas que aconteceram antes de usar o sistema. Ela entra só para o balanço (inativa, sem inscrição).</p>
        <div className="grid sm:grid-cols-4 gap-2">
          <input name="name" required placeholder="Nome (ex.: Turma Jul/2026)" className={`${input} sm:col-span-2`} />
          <input type="date" name="starts_at" required aria-label="Início" className={input} />
          <input type="date" name="ends_at" required aria-label="Fim" className={input} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input name="reported_student_count" required inputMode="numeric" placeholder="Nº de alunos" className={`${input} w-32`} />
          <SubmitButton className="px-3 py-1.5 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-sm font-medium rounded-lg">
            Adicionar turma
          </SubmitButton>
        </div>
        {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      </form>
    </details>
  )
}
