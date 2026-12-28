// Idade de hoje (dia do Brasil), calculada na hora de mostrar — nunca gravada.
// Só texto e números, sem Date na data de nascimento: o fuso não muda o dia.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

/** "27 anos", "8 meses" (antes de 1 ano); vazio se a data não serve. */
export function ageLabel(birthDate: string | null | undefined, today = todayISO()): string {
  const birth = ISO_DATE.exec(birthDate?.trim() ?? '')
  const ref = ISO_DATE.exec(today)
  if (!birth || !ref) return ''
  const [by, bm, bd] = birth.slice(1).map(Number)
  const [ry, rm, rd] = ref.slice(1).map(Number)
  let months = (ry - by) * 12 + (rm - bm)
  if (rd < bd) months--
  if (months < 0) return ''
  if (months < 12) return months === 1 ? '1 mês' : `${months} meses`
  const years = Math.floor(months / 12)
  return years === 1 ? '1 ano' : `${years} anos`
}

/** "06/01/1999 (27 anos)"; texto que não é data volta como está. */
export function birthDateLabel(birthDate: string | null | undefined, today?: string): string {
  const age = ageLabel(birthDate, today)
  return `${dateLabel(birthDate)}${age ? ` (${age})` : ''}`
}

function dateLabel(value: string | null | undefined): string {
  const text = value?.trim() ?? ''
  const m = ISO_DATE.exec(text)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : text
}

/** Leitura de um campo de data do formulário: nascimento sai com a idade. */
export function dateFieldLabel(key: string, value: unknown): unknown {
  if (typeof value !== 'string') return value
  return key.includes('nascimento') ? birthDateLabel(value) : dateLabel(value)
}
