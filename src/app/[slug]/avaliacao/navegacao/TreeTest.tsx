'use client'

import { useRef, useState, useTransition } from 'react'
import { ChevronRight, Loader2 } from 'lucide-react'
import type { TreeKey, TreeNode, TreeTask } from '@/lib/research/navTree'
import { enviarTesteNavegacao, type TaskAnswer } from './actions'

// Uma tarefa por vez, sobre a árvore só de texto. Abrir um item mostra o que
// tem dentro (abrir outro do mesmo nível fecha o anterior, como num menu);
// tocar num item final seleciona; "É aqui" confirma.
export function TreeTest({ slug, tree, nodes, tasks }: { slug: string; tree: TreeKey; nodes: TreeNode[]; tasks: Pick<TreeTask, 'id' | 'text'>[] }) {
  const [step, setStep] = useState<'intro' | number | 'fim'>('intro')
  const [openPath, setOpenPath] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [answers, setAnswers] = useState<TaskAnswer[]>([])
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const opened = useRef<Set<string>>(new Set())
  const startedAt = useRef(0)

  function begin(i: number) {
    setStep(i)
    setOpenPath([])
    setSelected(null)
    opened.current = new Set()
    startedAt.current = Date.now()
  }

  function toggle(node: TreeNode, depth: number) {
    setSelected(null)
    if (!node.children) { setSelected(node.id); return }
    opened.current.add(node.id)
    setOpenPath(prev => (prev[depth] === node.id ? prev.slice(0, depth) : [...prev.slice(0, depth), node.id]))
  }

  function finishTask(chosen: string | null) {
    if (typeof step !== 'number') return
    const answer: TaskAnswer = { taskId: tasks[step].id, chosen, opened: [...opened.current], seconds: (Date.now() - startedAt.current) / 1000 }
    const next = [...answers.filter(x => x.taskId !== answer.taskId), answer]
    setAnswers(next)
    if (step + 1 < tasks.length) { begin(step + 1); return }
    startTransition(async () => {
      const res = await enviarTesteNavegacao(slug, tree, next)
      if (res.ok) setStep('fim')
      else setError(res.error ?? 'Não foi possível salvar.')
    })
  }

  if (step === 'intro') {
    return (
      <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-6">
        <h1 className="text-xl font-bold text-gray-900">Teste de navegação</h1>
        <div className="space-y-2 text-sm text-gray-600">
          <p>São {tasks.length} tarefas curtas, uns 5 minutos. Em cada uma, procure no menu onde você faria aquilo e toque em <strong>É aqui</strong>.</p>
          <p>O menu aparece só em texto, de propósito. Imagine que você tem acesso a tudo, mesmo ao que não é da sua área.</p>
          <p>Não existe resposta errada: se você não achar, é o menu que precisa melhorar, não você. Se não souber, toque em <strong>Pular</strong>.</p>
          <p className="text-xs text-gray-500">Não guardamos o seu nome junto com as respostas.</p>
        </div>
        <button type="button" onClick={() => begin(0)} className="w-full rounded-lg bg-brand-600 px-4 py-3 text-sm font-semibold text-white hover:bg-brand-700">
          Começar
        </button>
      </div>
    )
  }

  if (step === 'fim') {
    return (
      <div className="rounded-xl border border-green-200 bg-white p-6 text-center">
        <h1 className="text-lg font-semibold text-gray-900">Obrigado!</h1>
        <p className="mt-1 text-sm text-gray-600">Suas respostas vão ajudar a decidir como organizar o menu.</p>
      </div>
    )
  }

  const task = tasks[step]
  const renderLevel = (level: TreeNode[], depth: number): React.ReactNode => (
    <ul className={depth > 0 ? 'ml-3 border-l border-gray-200 pl-2' : ''}>
      {level.map(node => {
        const isOpen = openPath[depth] === node.id
        const isSelected = selected === node.id
        return (
          <li key={node.id}>
            <button type="button" onClick={() => toggle(node, depth)} aria-expanded={node.children ? isOpen : undefined}
              className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                isSelected ? 'bg-brand-100 font-semibold text-brand-900 ring-1 ring-brand-400' : 'text-gray-800 hover:bg-gray-100'
              }`}>
              {node.children
                ? <ChevronRight className={`size-4 shrink-0 text-gray-400 transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden />
                : <span className="size-4 shrink-0" aria-hidden />}
              {node.label}
            </button>
            {node.children && isOpen && renderLevel(node.children, depth + 1)}
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 rounded-xl border border-brand-200 bg-brand-50 p-4 shadow-sm">
        <p className="text-xs font-medium text-brand-700">Tarefa {step + 1} de {tasks.length}</p>
        <p className="mt-1 text-base font-semibold text-gray-900">{task.text}</p>
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={!selected || pending} onClick={() => finishTask(selected)}
            className="flex-1 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-40">
            {pending ? <Loader2 className="mx-auto size-4 animate-spin" /> : 'É aqui'}
          </button>
          <button type="button" disabled={pending} onClick={() => finishTask(null)}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40">
            Pular
          </button>
        </div>
        {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      </div>
      <nav aria-label="Menu para o teste" className="rounded-xl border border-gray-200 bg-white p-2">
        {renderLevel(nodes, 0)}
      </nav>
    </div>
  )
}
