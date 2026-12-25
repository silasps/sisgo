// Regras da certidão anexada a cada verificação de antecedentes (migration
// 196). Compartilhado entre servidor e tela, sem nada de servidor aqui.

export const CHECK_TYPE_LABELS: Record<string, string> = {
  pf_federal: 'Certidão de Antecedentes Criminais — Polícia Federal (BR)',
  ssp_estadual: 'Certidão Estadual — SSP/Polícia Civil (BR)',
  bnmp_mandados: 'Mandados de prisão — BNMP/CNJ (BR)',
  police_clearance_estrangeiro: 'Police Clearance — certidão de antecedentes do país',
  autodeclaracao_conduta: 'Autodeclaração de conduta',
  referencia_conduta_menores: 'Checagem de referência — conduta com menores',
  outro: 'Outro',
}

/** Rótulo curto (sem o órgão), para listas e pendências. */
export function checkTypeShortLabel(checkType: string) {
  return CHECK_TYPE_LABELS[checkType]?.split(' — ')[0] ?? checkType
}

// Certidões emitidas por órgão: o arquivo é obrigatório para aprovar. As
// outras verificações (autodeclaração, referência, outro) aceitam anexo, mas
// não exigem.
// A consulta de mandados (BNMP) entra junto: o resultado impresso ou a foto
// da tela é o comprovante.
const CERTIDAO_TYPES = new Set(['pf_federal', 'ssp_estadual', 'bnmp_mandados', 'police_clearance_estrangeiro'])

export function requiresDocument(checkType: string) {
  return CERTIDAO_TYPES.has(checkType)
}

export const OPEN_CHECK_STATUSES = ['pendente', 'solicitado', 'em_analise']

export type CheckLike = {
  check_type?: string | null
  status: string
  flagged_concern?: boolean | null
  document_path?: string | null
}

/**
 * Verificação ainda em aberto: status pendente/solicitado/em análise, ou
 * certidão marcada como aprovada sem o arquivo (aprovações de antes do anexo
 * existir). Reprovada e "não se aplica" não estão em aberto (reprovada é
 * alerta, tratado à parte).
 */
export function isCheckOpen(check: CheckLike) {
  if (OPEN_CHECK_STATUSES.includes(check.status)) return true
  return check.status === 'aprovado' && !!check.check_type && requiresDocument(check.check_type) && !check.document_path
}

/** Certidões que ainda faltam tirar ou anexar: a pendência que fica no cadastro. */
export function missingCertidoes<T extends CheckLike>(checks: T[]): T[] {
  return checks.filter(c => !!c.check_type && requiresDocument(c.check_type) && isCheckOpen(c))
}

export function formatFileSize(bytes: number | null | undefined) {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
}
