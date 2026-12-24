// Conferência simples do comprovante de Pix anexado no formulário: lê o
// texto do arquivo (PDF direto; imagem por OCR no próprio celular — ver
// components/forms/useReceiptCheck.ts) e procura sinais de comprovante de
// Pix, o valor esperado e o favorecido. Serve para pegar arquivo errado
// (foto qualquer, outro documento), não prova que o dinheiro caiu: um print
// editado passa. Por isso nunca bloqueia — avisa a pessoa e marca para a
// equipe conferir.

/** `ilegivel`: a leitura falhou (arquivo que o navegador não abre etc.), não é aviso. */
export type ReceiptVerdict = 'ok' | 'duvida' | 'nao_parece' | 'ilegivel'

export type ReceiptCheck = {
  verdict: ReceiptVerdict
  /** Achou no texto o valor esperado da inscrição. */
  amount_ok: boolean
  /** Achou a chave Pix ou o nome do favorecido. */
  recipient_ok: boolean
  /** Achou um ID de transação Pix (E2E: "E" + 31 caracteres). */
  e2e: boolean
  source: 'pdf' | 'imagem'
  /** A pessoa viu o aviso e mandou mesmo assim. */
  confirmed?: boolean
}

export type ReceiptExpected = {
  amount?: number | null
  pixKey?: string | null
  beneficiary?: string | null
}

const KEYWORDS = [
  'pix', 'comprovante', 'transferencia', 'pagamento', 'recebedor', 'favorecido', 'destino',
  'destinatario', 'pagador', 'origem', 'valor', 'autenticacao', 'id da transacao', 'instituicao', 'chave',
]
// Palavras do nome do favorecido que não identificam ninguém.
const NAME_STOP = new Set(['para', 'com', 'uma', 'das', 'dos', 'ltda', 'eireli', 'associacao', 'igreja', 'base'])

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** Valores em reais escritos no texto ("1.250,00", "450,00", "1250.00"). */
function moneyValues(text: string): number[] {
  const out: number[] = []
  for (const m of text.matchAll(/(\d{1,3}(?:[.\s]\d{3})+|\d+)[,.](\d{2})(?!\d)/g)) {
    const value = Number(`${m[1].replace(/[.\s]/g, '')}.${m[2]}`)
    if (Number.isFinite(value)) out.push(value)
  }
  return out
}

export function analyzeReceiptText(raw: string, expected: ReceiptExpected, source: ReceiptCheck['source']): ReceiptCheck {
  const text = normalize(raw)
  const compact = text.replace(/\s+/g, '')
  const base = { amount_ok: false, recipient_ok: false, e2e: false, source }
  // Sem texto quase nenhum: foto qualquer (ou print ilegível) — comprovante
  // sempre tem bastante texto. "ilegivel" fica só para quando a leitura falha.
  if (compact.length < 25) return { verdict: 'nao_parece', ...base }

  // ID fim-a-fim do Pix: E + ISPB (8 dígitos) + data/hora (12 dígitos) + 11 caracteres.
  const e2e = /e\d{8}20\d{10}[a-z0-9]{11}/.test(compact)
  const hits = KEYWORDS.filter(k => text.includes(k)).length
  const core = text.includes('pix') || text.includes('transferencia') || text.includes('comprovante')
  const looksLikeReceipt = e2e || (core && hits >= 2)

  const amount = expected.amount ?? 0
  const amount_ok = amount > 0 && moneyValues(text).some(v => Math.abs(v - amount) < 0.01)

  const key = (expected.pixKey ?? '').trim()
  const keyDigits = key.replace(/\D/g, '')
  const keyIsText = /[a-z@]/i.test(key) && !/^\+?[\d\s().-]+$/.test(key)
  const keyOk = keyIsText
    ? compact.includes(normalize(key).replace(/\s+/g, ''))
    : keyDigits.length >= 11 && text.replace(/\D/g, '').includes(keyDigits)
  const words = normalize(expected.beneficiary ?? '').split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !NAME_STOP.has(w))
  const nameHits = words.filter(w => text.includes(w)).length
  const nameOk = words.length > 0 && nameHits >= Math.min(2, words.length)
  const recipient_ok = keyOk || nameOk

  const verdict: ReceiptVerdict = !looksLikeReceipt ? 'nao_parece' : amount_ok || recipient_ok ? 'ok' : 'duvida'
  return { verdict, amount_ok, recipient_ok, e2e, source }
}

/** O que veio do navegador junto do arquivo — só os campos conhecidos. */
export function sanitizeReceiptCheck(raw: unknown): ReceiptCheck | null {
  if (typeof raw !== 'string' || raw.length > 500) return null
  try {
    const v = JSON.parse(raw) as Record<string, unknown>
    if (!['ok', 'duvida', 'nao_parece', 'ilegivel'].includes(v.verdict as string)) return null
    return {
      verdict: v.verdict as ReceiptVerdict,
      amount_ok: v.amount_ok === true,
      recipient_ok: v.recipient_ok === true,
      e2e: v.e2e === true,
      source: v.source === 'pdf' ? 'pdf' : 'imagem',
      ...(v.confirmed === true ? { confirmed: true } : {}),
    }
  } catch {
    return null
  }
}

/** Resumo para a equipe (detalhe da inscrição e painel do evento). */
export function receiptCheckSummary(check: ReceiptCheck | null | undefined): { label: string; tone: 'green' | 'amber' | 'red' | 'gray' } | null {
  if (!check) return null
  if (check.verdict === 'ilegivel') return { label: 'Leitura automática: não foi possível ler o arquivo', tone: 'gray' }
  if (check.verdict === 'nao_parece') return { label: 'Leitura automática: não parece comprovante de Pix', tone: 'red' }
  if (check.verdict === 'duvida') return { label: 'Leitura automática: parece comprovante, mas sem o valor nem o favorecido', tone: 'amber' }
  if (check.amount_ok && check.recipient_ok) return { label: 'Leitura automática: valor e favorecido conferem', tone: 'green' }
  if (check.amount_ok) return { label: 'Leitura automática: valor confere (favorecido não encontrado)', tone: 'green' }
  return { label: 'Leitura automática: favorecido confere, valor diferente ou não encontrado', tone: 'amber' }
}
