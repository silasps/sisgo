// Afastamento e desligamento temporário (migration 176) — regras e rótulos
// sem dependência de servidor (usados nos formulários e nas telas).
// Lógica de banco: src/lib/staff/leave.ts.

export type RequestKind = 'definitivo' | 'desligamento_temporario' | 'afastamento'
export type LeaveKind = Exclude<RequestKind, 'definitivo'>
export type LeaveStatus = 'ativo' | 'vencido' | 'retornou' | 'convertido' | 'encerrado'

/** Cada período (e cada prorrogação do afastamento) vai até 3 meses. */
export const LEAVE_MAX_MONTHS = 3
/** Lembrete por e-mail/push antes do fim do período. */
export const LEAVE_REMINDER_DAYS = 15

export const REQUEST_KIND_LABEL: Record<RequestKind, string> = {
  definitivo: 'Desligamento',
  desligamento_temporario: 'Desligamento temporário',
  afastamento: 'Afastamento temporário',
}

/** O que cada tipo significa — mostrado no formulário e na conclusão. */
export const REQUEST_KIND_HELP: Record<RequestKind, string> = {
  definitivo: 'Encerra o serviço na base: o acesso ao sistema é encerrado e, para voltar, é preciso passar de novo pelo processo de ligação.',
  desligamento_temporario: `Pausa de até ${LEAVE_MAX_MONTHS} meses sem taxa de ligação: sai da hospedagem e da equipe, fica sem os termos de obreiro ligado e o login vira só consulta. Voltando no prazo, retoma de onde parou; passado o prazo, vira desligamento definitivo.`,
  afastamento: `Afastamento de até ${LEAVE_MAX_MONTHS} meses continuando ligado à base: a taxa de ligação continua e se mantêm o acesso, os termos, a equipe e a liderança. Manter o quarto na hospedagem é opcional.`,
}

export function declarationText(kind: RequestKind): string {
  const what = kind === 'definitivo' ? 'o meu desligamento' : kind === 'afastamento' ? 'o meu afastamento temporário' : 'o meu desligamento temporário'
  return `Declaro que estou solicitando ${what} desta base e que as informações acima são verdadeiras.`
}

export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = {
  ativo: 'Em andamento',
  vencido: 'Prazo vencido',
  retornou: 'Retornou',
  convertido: 'Virou desligamento definitivo',
  encerrado: 'Encerrado com desligamento',
}

export function isLeaveKind(kind: string | null | undefined): kind is LeaveKind {
  return kind === 'desligamento_temporario' || kind === 'afastamento'
}

/** "AAAA-MM-DD" de hoje no fuso da base. */
export function todayIso(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
}

/** Soma meses a uma data "AAAA-MM-DD" (31/01 + 1 mês = último dia de fevereiro). */
export function addMonthsIso(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const target = new Date(Date.UTC(y, m - 1 + months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d, lastDay))
  return target.toISOString().slice(0, 10)
}

/** Soma dias a uma data "AAAA-MM-DD". */
export function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** Data máxima de fim a partir de `from` (início do período ou fim anterior, na prorrogação). */
export function maxLeaveEnd(from: string = todayIso()): string {
  return addMonthsIso(from, LEAVE_MAX_MONTHS)
}

export function fmtIsoDate(date: string): string {
  const [y, m, d] = date.split('-')
  return `${d}/${m}/${y}`
}

/** Dias corridos de hoje até `date` (negativo = já passou). */
export function daysUntil(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const [ty, tm, td] = todayIso().split('-').map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000)
}
