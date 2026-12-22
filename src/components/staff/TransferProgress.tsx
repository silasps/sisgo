import Link from '@/components/ui/PrefetchLink'
import type { ReactNode } from 'react'
import { Check, Hourglass, X } from 'lucide-react'

// Linha do tempo de uma transferência entre unidades, do jeito que cada lado
// precisa ler: em que pé está, de quem é a vez e o que (não) fazer agora.
// Fluxo (lib/processes): líder de origem pede → líder do destino aceita ou
// recusa → DH dá o OK final em /processos → a pessoa entra na equipe.

type StepState = 'done' | 'current' | 'failed' | 'todo'

type Props = {
  status: string
  personName: string
  fromName: string
  toName: string
  /** Quem está lendo: muda o texto do "próximo passo". */
  viewer: 'origem' | 'destino'
  /** Nomes de quem dá o OK final (getDhNames). */
  dhNames?: string[]
  /** Link pra quem pode dar o OK final (gestão), em /processos. */
  okHref?: string | null
  /** Indo pro ministério do DH (migration 186): o aceite do líder já conclui, sem a etapa do DH. */
  finalOnAccept?: boolean
  /** Botão/form da página (ex. "Concluir transferência"), dentro da caixa do próximo passo. */
  action?: ReactNode
}

function stepStates(status: string): StepState[] {
  switch (status) {
    case 'pendente_destino':  return ['done', 'current', 'todo', 'todo']
    case 'aceito_destino':    return ['done', 'done', 'current', 'todo']
    case 'rejeitado_destino': return ['done', 'failed', 'current', 'todo']
    case 'efetivado':         return ['done', 'done', 'done', 'done']
    case 'rejeitado_dh':      return ['done', 'done', 'failed', 'todo']
    default:                  return ['done', 'todo', 'todo', 'todo']
  }
}

const joinNames = (names: string[]) => names.length <= 1
  ? names.join('')
  : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`

function nextStep(p: Props): { title: string; body: string; tone: 'amber' | 'blue' | 'purple' | 'green' | 'gray' } {
  const first = p.personName.split(' ')[0] || p.personName
  const { status, viewer, fromName, toName } = p
  if (p.finalOnAccept && status === 'pendente_destino') {
    return viewer === 'destino'
      ? { title: 'Sua vez', body: `Leia a avaliação e aceite ou recuse ${first}. Seu aceite já conclui: ${first} entra na equipe na hora, sem o OK final do DH.`, tone: 'amber' }
      : { title: `Esperando ${toName}`, body: `O líder de ${toName} vai aceitar ou recusar, e a resposta dele já conclui. Até lá ${first} continua na sua equipe.`, tone: 'amber' }
  }
  // Aceita antes da regra do DH (migration 186): falta só concluir.
  if (p.finalOnAccept && status === 'aceito_destino') {
    return viewer === 'destino'
      ? { title: 'Falta concluir', body: `Você já aceitou. Conclua para ${first} entrar na equipe — para o DH não precisa de OK final.`, tone: 'blue' }
      : { title: `${toName} aceitou`, body: `Falta o líder de ${toName} concluir. Até lá ${first} continua na sua equipe.`, tone: 'blue' }
  }
  if (p.finalOnAccept && status === 'rejeitado_dh') {
    return { title: `${toName} recusou`, body: `${first} continua em ${fromName}.`, tone: 'gray' }
  }
  if (status === 'pendente_destino') {
    return viewer === 'destino'
      ? { title: 'Sua vez', body: `Leia a avaliação e aceite ou recuse ${first}.`, tone: 'amber' }
      : { title: `Esperando ${toName}`, body: `O líder de ${toName} vai aceitar ou recusar. Até lá ${first} continua na sua equipe.`, tone: 'amber' }
  }
  if (status === 'aceito_destino') {
    return viewer === 'destino'
      ? { title: 'Agora é com o DH', body: `Você não precisa fazer mais nada. O DH confere e dá o OK final; quando der, ${first} aparece em Membros aqui.`, tone: 'blue' }
      : { title: 'Agora é com o DH', body: `${toName} aceitou. Falta o OK final do DH; até lá ${first} continua na sua equipe.`, tone: 'blue' }
  }
  if (status === 'rejeitado_destino') {
    return viewer === 'destino'
      ? { title: 'Você recusou · o DH decide', body: `Se o DH confirmar a recusa, ${first} continua em ${fromName}. Você não precisa fazer mais nada.`, tone: 'purple' }
      : { title: `${toName} recusou · o DH decide`, body: `O DH dá a decisão final. Até lá ${first} continua na sua equipe.`, tone: 'purple' }
  }
  if (status === 'efetivado') {
    return { title: 'Concluída', body: `${first} agora faz parte de ${toName}.`, tone: 'green' }
  }
  if (status === 'rejeitado_dh') {
    return { title: 'O DH não confirmou', body: `${first} continua em ${fromName}.`, tone: 'gray' }
  }
  return { title: 'Em andamento', body: '', tone: 'gray' }
}

const TONE: Record<string, string> = {
  amber:  'bg-amber-50 border-amber-200 text-amber-900',
  blue:   'bg-blue-50 border-blue-200 text-blue-900',
  purple: 'bg-purple-50 border-purple-200 text-purple-900',
  green:  'bg-green-50 border-green-200 text-green-900',
  gray:   'bg-gray-50 border-gray-200 text-gray-700',
}

export function TransferProgress(props: Props) {
  const { status, personName, fromName, toName, okHref, finalOnAccept, action } = props
  // Quem tem o papel de DH e está sendo transferido não aparece como quem
  // dá o OK da própria transferência.
  const dhNames = (props.dhNames ?? []).filter(n => n !== personName)
  // Indo pro DH: 3 passos — o aceite do líder de lá já é o final.
  const states = finalOnAccept
    ? ({
        pendente_destino: ['done', 'current', 'todo'],
        aceito_destino:   ['done', 'done', 'current'],
        rejeitado_destino: ['done', 'failed', 'todo'],
        efetivado:        ['done', 'done', 'done'],
        rejeitado_dh:     ['done', 'failed', 'todo'],
      } as Record<string, StepState[]>)[status] ?? stepStates(status)
    : stepStates(status)
  const steps = finalOnAccept
    ? [
        { label: 'Pedido', sub: fromName },
        { label: status === 'rejeitado_dh' ? 'Recusou' : 'Aceite', sub: `${toName} · final` },
        { label: 'Na equipe', sub: toName },
      ]
    : [
        { label: 'Pedido', sub: fromName },
        { label: status === 'rejeitado_destino' ? 'Recusou' : 'Aceite', sub: toName },
        { label: 'OK do DH', sub: { done: 'confirmado', current: 'aguardando', failed: 'não confirmou', todo: '' }[states[2]] },
        { label: 'Na equipe', sub: toName },
      ]
  const next = nextStep(props)
  const waitingDh = !finalOnAccept && states[2] === 'current'

  return (
    <div className="space-y-3">
      <ol className="isolate flex items-start" aria-label="Andamento da transferência">
        {steps.map((s, i) => {
          const st = states[i]
          const lineDone = i > 0 && states[i - 1] !== 'todo' && st !== 'todo'
          return (
            <li key={s.label} className="relative flex min-w-0 flex-1 flex-col items-center text-center">
              {i > 0 && (
                <span aria-hidden className={`absolute right-1/2 top-3 -z-10 h-0.5 w-full ${lineDone ? 'bg-green-400' : 'bg-gray-200'}`} />
              )}
              <span
                className={`flex size-6 items-center justify-center rounded-full text-[11px] font-semibold ring-4 ring-white ${
                  st === 'done' ? 'bg-green-500 text-white'
                  : st === 'current' ? 'bg-blue-600 text-white !ring-blue-100'
                  : st === 'failed' ? 'bg-red-500 text-white'
                  : 'bg-gray-100 text-gray-400'
                }`}
              >
                {st === 'done' ? <Check size={14} strokeWidth={3} aria-hidden />
                  : st === 'current' ? <Hourglass size={12} aria-hidden />
                  : st === 'failed' ? <X size={14} strokeWidth={3} aria-hidden />
                  : i + 1}
              </span>
              <span className={`mt-1 text-[11px] font-semibold leading-tight ${st === 'todo' ? 'text-gray-400' : st === 'failed' ? 'text-red-600' : st === 'current' ? 'text-blue-700' : 'text-gray-700'}`}>
                {s.label}
                <span className="sr-only">
                  {st === 'done' ? ' (feito)' : st === 'current' ? ' (agora)' : st === 'failed' ? ' (recusado)' : ' (depois)'}
                </span>
              </span>
              <span className="line-clamp-2 px-1 text-[10px] leading-tight text-gray-400">{s.sub}</span>
            </li>
          )
        })}
      </ol>

      <div className={`rounded-lg border px-3 py-2 text-xs ${TONE[next.tone]}`}>
        <p className="font-semibold">{next.title}</p>
        {next.body && <p className="mt-0.5">{next.body}</p>}
        {waitingDh && dhNames.length > 0 && (
          <p className="mt-1 opacity-80">Quem dá o OK final: {joinNames(dhNames)}.</p>
        )}
        {waitingDh && okHref && (
          <Link href={okHref} className="mt-2 inline-flex items-center rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700">
            Dar o OK final →
          </Link>
        )}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  )
}
