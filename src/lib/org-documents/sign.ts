import { createHash } from 'crypto'
import type { DocSection } from './catalog'

const sha256 = (v: string | Uint8Array) => createHash('sha256').update(v).digest('hex')

export const fileHash = (bytes: Uint8Array) => sha256(bytes)

/** Impressão digital do conteúdo publicado: muda se uma vírgula mudar. */
export function contentHash(v: { title: string; format: string; sections: DocSection[]; fileHash: string | null; declarations: string[] }) {
  return sha256(JSON.stringify([
    v.title, v.format,
    v.format === 'pdf' ? v.fileHash : v.sections.map(s => [s.title, s.body, s.side]),
    v.declarations,
  ]))
}

export type SignaturePayload = {
  versionId: string; contentHash: string | null
  signerName: string; signerDocumentType: string; signerDocument: string
  guardianName: string | null; guardianDocument: string | null
  declarations: string[]; ip: string | null; userAgent: string | null; signedAt: string
}

/** Código de conferência da assinatura (recalculável a partir do registro). */
export function signatureHash(p: SignaturePayload) {
  return sha256(JSON.stringify([
    p.versionId, p.contentHash, p.signerName, p.signerDocumentType, p.signerDocument,
    p.guardianName, p.guardianDocument, p.declarations, p.ip, p.userAgent, new Date(p.signedAt).toISOString(),
  ]))
}
