// Entrevista de saída — perguntas e regra de alerta. Respostas rápidas
// (notas 1–5 e sim/não), com espaço para texto. Visível só para DH e
// liderança da base (RLS em staff_exit_interviews, migration 175).

export const EXIT_RATINGS = [
  { key: 'geral', label: 'Seu tempo na base, no geral' },
  { key: 'recepcao', label: 'Recepção e integração quando você chegou' },
  { key: 'hospitalidade', label: 'Hospitalidade e moradia' },
  { key: 'convivencia', label: 'Convivência entre os irmãos' },
  { key: 'lideranca', label: 'Cuidado e acompanhamento da liderança' },
  { key: 'espiritual', label: 'Vida espiritual e discipulado' },
] as const

export type ExitAnswers = {
  ratings: Record<string, number>
  concorda: 'sim' | 'em_parte' | 'nao'
  pontos_fortes: string
  melhorias: string
  aconteceu_algo: boolean
  aconteceu_texto: string
  quer_conversar: boolean
  voltaria: 'sim' | 'talvez' | 'nao'
  outros: string
}

export const CONCORDA_LABEL: Record<string, string> = { sim: 'Sim', em_parte: 'Em parte', nao: 'Não' }
export const VOLTARIA_LABEL: Record<string, string> = { sim: 'Sim', talvez: 'Talvez', nao: 'Não' }

/** Motivos de alerta pra liderança — vazio = sem alerta. */
export function computeExitFlags(a: ExitAnswers): string[] {
  const out: string[] = []
  for (const r of EXIT_RATINGS) {
    const n = a.ratings[r.key]
    if (n && n <= 2) out.push(`Nota ${n} em "${r.label}"`)
  }
  if (a.concorda === 'nao') out.push('Não concorda com a forma como o desligamento foi conduzido')
  if (a.aconteceu_algo) out.push('Relatou algo que a liderança precisa saber')
  if (a.quer_conversar) out.push('Quer conversar com alguém da liderança')
  return out
}

export function parseExitAnswers(fd: FormData): { answers: ExitAnswers } | { error: string } {
  const ratings: Record<string, number> = {}
  for (const r of EXIT_RATINGS) {
    const n = Number(fd.get(`rating_${r.key}`))
    if (!n || n < 1 || n > 5) return { error: `Dê uma nota para "${r.label}".` }
    ratings[r.key] = n
  }
  const concorda = fd.get('concorda') as ExitAnswers['concorda'] | null
  const voltaria = fd.get('voltaria') as ExitAnswers['voltaria'] | null
  if (!concorda || !['sim', 'em_parte', 'nao'].includes(concorda)) return { error: 'Responda se concorda com a forma como o desligamento foi conduzido.' }
  if (!voltaria || !['sim', 'talvez', 'nao'].includes(voltaria)) return { error: 'Responda se voltaria a servir aqui.' }
  const text = (k: string) => ((fd.get(k) as string | null) ?? '').trim().slice(0, 4000)
  const aconteceu = fd.get('aconteceu_algo') === 'sim'
  if (aconteceu && !text('aconteceu_texto')) return { error: 'Conte o que aconteceu — é sigiloso, só a liderança da base vê.' }
  return {
    answers: {
      ratings, concorda, voltaria,
      pontos_fortes: text('pontos_fortes'),
      melhorias: text('melhorias'),
      aconteceu_algo: aconteceu,
      aconteceu_texto: aconteceu ? text('aconteceu_texto') : '',
      quer_conversar: fd.get('quer_conversar') === 'sim',
      outros: text('outros'),
    },
  }
}
