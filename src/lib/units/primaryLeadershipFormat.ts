// Formatação da liderança principal, sem dependências de servidor (usada nas
// telas cliente). Dados e regras: ./primaryLeadership.ts.

export type PrimaryChange = {
  id: string; unitName: string; changedByName: string | null; changedByRole: string | null
  bySelf: boolean; createdAt: string
}

/**
 * "definida por você em 21/12/2026 às 14:30" (o líder vendo a própria) /
 * "definida pelo próprio líder em ..." (gestão vendo) / "definida por Maria (DH) em ..."
 */
export function describeChange(c: PrimaryChange, viewerIsLeader: boolean): string {
  const when = new Date(c.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const who = c.bySelf
    ? (viewerIsLeader ? 'por você' : 'pelo próprio líder')
    : `por ${c.changedByName ?? 'alguém da gestão'}${c.changedByRole ? ` (${c.changedByRole})` : ''}`
  return `${c.unitName}: definida ${who} em ${when.replace(', ', ' às ')}`
}
