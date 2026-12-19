// Avaliação que o líder faz ao pedir a transferência de um obreiro
// (ministry_transfers.evaluation/sender_report, migration 185): notas de 0 a
// 10 por critério, o motivo da saída e um relato descritivo obrigatório. Quem
// recebe (líder de destino) e o DH leem isso antes de decidir.
//
// A nota é guardada junto com o texto do critério ({key, label, score}): se a
// lista abaixo mudar, avaliações antigas continuam mostrando o que foi
// perguntado na época.

export type TransferScore = { key: string; label: string; score: number }

export const TRANSFER_CRITERIA: ReadonlyArray<{ key: string; label: string; hint: string }> = [
  { key: 'compromisso', label: 'Compromisso e responsabilidade', hint: 'Cumpre o que assume e cuida das tarefas sem precisar de cobrança.' },
  { key: 'pontualidade', label: 'Pontualidade e presença', hint: 'Chega no horário e está presente nas atividades e reuniões.' },
  { key: 'equipe', label: 'Trabalho em equipe', hint: 'Colabora, se relaciona bem e lida bem com conflitos.' },
  { key: 'servico', label: 'Atitude de serviço', hint: 'Disposição para servir, inclusive fora da própria função.' },
  { key: 'correcao', label: 'Abertura a orientação e correção', hint: 'Recebe bem orientação e correção e muda a partir delas.' },
  { key: 'iniciativa', label: 'Iniciativa', hint: 'Vê o que precisa ser feito, age e propõe soluções.' },
  { key: 'comunicacao', label: 'Comunicação', hint: 'Avisa, pergunta e dá retorno, com clareza e respeito.' },
  { key: 'carater', label: 'Caráter e vida espiritual', hint: 'Integridade, maturidade e vida devocional.' },
]

/** Tamanho mínimo do relato — "bem descritivo", não uma frase solta. */
export const SENDER_REPORT_MIN = 100

export const scoreFieldName = (key: string) => `score_${key}`

/** Lê as notas do formulário. null = faltou alguma ou veio fora de 0–10. */
export function parseTransferScores(fd: FormData): TransferScore[] | null {
  const out: TransferScore[] = []
  for (const c of TRANSFER_CRITERIA) {
    const raw = fd.get(scoreFieldName(c.key))
    const score = typeof raw === 'string' && raw !== '' ? Number(raw) : NaN
    if (!Number.isInteger(score) || score < 0 || score > 10) return null
    out.push({ key: c.key, label: c.label, score })
  }
  return out
}

/** Aceita só o formato esperado vindo do banco (jsonb). */
export function asTransferScores(value: unknown): TransferScore[] | null {
  if (!Array.isArray(value)) return null
  const scores = value.filter((v): v is TransferScore =>
    !!v && typeof v === 'object' && typeof (v as TransferScore).label === 'string' && typeof (v as TransferScore).score === 'number')
  return scores.length > 0 ? scores : null
}

export const averageScore = (scores: TransferScore[]) =>
  Math.round((scores.reduce((sum, s) => sum + s.score, 0) / scores.length) * 10) / 10
