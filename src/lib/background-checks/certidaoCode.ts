import type { SupabaseClient } from '@supabase/supabase-js'

// Lê do PDF do atestado da Polícia Federal o número da certidão (o que o
// site da PF pede para validar) e a data de emissão. O PDF que a PF gera tem
// texto, então basta o unpdf; foto ou PDF escaneado não têm, e aí não sai
// nada (o DH digita o número na tela).
//
// document_code (migration 201): null = ainda não lido; '' = lido e sem
// número (a tela pede para digitar); senão, o número.
//
// Trecho do texto do atestado:
//   "N° 238595812026 ... Esta certidão foi expedida em 24/12/2026 às 14:13
//    ... digitando o número da certidão 238595812026. Este documento é valido
//    por 90 dias."

export type CertidaoInfo = { code: string | null; issuedAt: string | null }

const EMPTY: CertidaoInfo = { code: null, issuedAt: null }
const BUCKET = 'staff-application-documents'
export const PF_VALIDITY_DAYS = 90

export function parsePfCertidaoText(text: string): CertidaoInfo {
  const flat = text.replace(/\s+/g, ' ')
  const code = flat.match(/n[úu]mero da certid[ãa]o:?\s*(\d{6,20})/i)?.[1]
    ?? flat.match(/\bN\s?[°º]\s*(\d{6,20})/)?.[1]
    ?? null
  const d = flat.match(/expedida em (\d{2})\/(\d{2})\/(\d{4})/i)
  const issuedAt = d ? `${d[3]}-${d[2]}-${d[1]}` : null
  return { code, issuedAt }
}

export async function extractPfCertidaoFromPdf(bytes: Uint8Array): Promise<CertidaoInfo> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf')
    const pdf = await getDocumentProxy(bytes)
    const { text } = await extractText(pdf, { mergePages: true })
    return parsePfCertidaoText(text)
  } catch {
    return EMPTY
  }
}

/** Baixa a certidão do armazenamento e lê o número; só para o atestado da PF em PDF. */
export async function extractPfCertidaoFromStorage(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: SupabaseClient<any, any, any>,
  path: string,
): Promise<CertidaoInfo> {
  const { data } = await db.storage.from(BUCKET).download(path)
  if (!data) return EMPTY
  return extractPfCertidaoFromPdf(new Uint8Array(await data.arrayBuffer()))
}

export function shouldReadPfCode(checkType: string | null | undefined, mime: string | null | undefined) {
  return checkType === 'pf_federal' && mime === 'application/pdf'
}

/**
 * Campos para gravar na verificação: o número e, se a emissão ainda estiver
 * vazia, a data de emissão lida e a validade (90 dias, como diz o atestado).
 */
export function certidaoUpdateFields(info: CertidaoInfo, current: { issued_at: string | null; expires_at: string | null }) {
  const fields: { document_code: string; issued_at?: string; expires_at?: string } = { document_code: info.code ?? '' }
  if (info.issuedAt && !current.issued_at) {
    fields.issued_at = info.issuedAt
    if (!current.expires_at) {
      const exp = new Date(`${info.issuedAt}T12:00:00Z`)
      exp.setUTCDate(exp.getUTCDate() + PF_VALIDITY_DAYS)
      fields.expires_at = exp.toISOString().slice(0, 10)
    }
  }
  return fields
}

type CheckForCode = {
  id: string
  check_type: string
  document_path: string | null
  document_mime: string | null
  document_code?: string | null
  issued_at?: string | null
  expires_at?: string | null
}

/**
 * Certidões da PF anexadas antes da leitura automática (ou cuja leitura
 * falhou): lê o número agora, grava e já devolve nas linhas. Roda uma vez por
 * certidão; depois disso document_code deixa de ser null. Só preenche
 * emissão/validade quando a linha trouxe esses campos e eles estão vazios.
 */
export async function fillMissingPfCodes<T extends CheckForCode>(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: SupabaseClient<any, any, any>,
  rows: T[],
): Promise<void> {
  const pending = rows.filter(r => r.document_path && r.document_code == null && shouldReadPfCode(r.check_type, r.document_mime))
  if (!pending.length) return
  await Promise.all(pending.map(async row => {
    const info = await extractPfCertidaoFromStorage(db, row.document_path!)
    const fields = 'issued_at' in row
      ? certidaoUpdateFields(info, { issued_at: row.issued_at ?? null, expires_at: row.expires_at ?? null })
      : { document_code: info.code ?? '' }
    const { error } = await db.from('background_checks').update(fields).eq('id', row.id)
    if (!error) Object.assign(row, fields)
  }))
}
