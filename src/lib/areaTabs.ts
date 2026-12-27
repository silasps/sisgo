// Áreas com abas (estudo "SISGO claro e fácil", aprovado em 2026-12-24 para
// Cozinha, Solicitações/Manutenção e Financeiro): um item no menu por área e
// as telas dela como abas — mesmo molde das unidades (princípio 8). O trabalho
// do dia a dia vem primeiro e as configurações por último (princípio 4).
// Cada tela continua conferindo o próprio acesso; aqui só se decide o que
// aparece como aba.

export type AreaTab = {
  href: string
  label: string
  icon?: 'geral' | 'refeicoes' | 'estoque' | 'receitas' | 'solicitacoes' | 'cobrancas' | 'repasses' | 'contas' | 'relatorios' | 'tabela' | 'configuracoes'
  /** Nome na busca de telas (quando difere do rótulo da aba). */
  searchLabel?: string
}

export function cozinhaTabs(slug: string): AreaTab[] {
  const base = `/${slug}/cozinha`
  return [
    { href: base, label: 'Refeições', icon: 'refeicoes', searchLabel: 'Cozinha' },
    { href: `${base}/estoque`, label: 'Estoque', icon: 'estoque', searchLabel: 'Estoque da cozinha' },
    { href: `${base}/receitas`, label: 'Receitas', icon: 'receitas' },
  ]
}

/** A central de solicitações atende vários setores; o estoque é só da manutenção. */
export function solicitacoesTabs(slug: string, canSeeMaintenanceStock: boolean): AreaTab[] {
  const base = `/${slug}/manutencao`
  return [
    { href: base, label: 'Solicitações', icon: 'solicitacoes' },
    ...(canSeeMaintenanceStock
      ? [{ href: `${base}/estoque`, label: 'Estoque da manutenção', icon: 'estoque' as const }]
      : []),
  ]
}

/** "Repasses" só aparece para quem cuida do recebimento (lib/auth/payment-access.ts). */
export function financeiroTabs(slug: string, canManagePayments: boolean): AreaTab[] {
  const base = `/${slug}/financeiro`
  return [
    { href: base, label: 'Visão geral', icon: 'geral', searchLabel: 'Financeiro' },
    { href: `${base}/cobrancas`, label: 'Cobranças', icon: 'cobrancas' },
    ...(canManagePayments ? [{ href: `${base}/repasses`, label: 'Repasses', icon: 'repasses' as const, searchLabel: 'Recebimentos e repasses' }] : []),
    { href: `${base}/contas-pagar`, label: 'Contas a pagar', icon: 'contas' },
    { href: `${base}/relatorios`, label: 'Relatórios', icon: 'relatorios', searchLabel: 'Relatórios financeiros' },
    { href: `${base}/tabela-valores`, label: 'Tabela de valores', icon: 'tabela' },
    { href: `${base}/configuracoes-pagamento`, label: 'Configurações', icon: 'configuracoes', searchLabel: 'Configurações de pagamento' },
  ]
}
