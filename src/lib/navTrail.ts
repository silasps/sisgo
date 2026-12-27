// Trilha "você está aqui" (princípio 3, CLAUDE.md): o Header monta o
// caminho a partir do endereço, com o nome de cada tela "mãe" que existe de
// verdade. Só entram aqui telas de lista/área — telas de um registro (uma
// pessoa, um quarto) ficam de fora e aparecem como título.
//
// Uma tela nova que tenha subtelas: inclua a rota aqui com o mesmo nome do
// menu. A rota antiga que redireciona aponta para o destino (`href`).

export type TrailItem = { label: string; href: string }

const LABELS: Record<string, { label: string; href?: string }> = {
  '/escolas': { label: 'Escolas' },
  '/eventos': { label: 'Eventos' },
  '/checkin': { label: 'Eventos', href: '/eventos' },
  '/ministerios': { label: 'Ministérios' },
  '/pessoas': { label: 'Pessoas' },
  '/inscricoes': { label: 'Inscrições' },
  '/hospedagem': { label: 'Hospedagem' },
  '/hospedagem/quartos': { label: 'Quartos' },
  '/hospedagem/lavanderia': { label: 'Lavanderia' },
  '/hospedagem/professores': { label: 'Professor Visitante' },
  '/financeiro': { label: 'Financeiro' },
  '/financeiro/repasses': { label: 'Repasses' },
  '/cozinha': { label: 'Cozinha' },
  '/manutencao': { label: 'Solicitações' },
  '/configuracoes': { label: 'Configurações' },
  '/configuracoes/documentos': { label: 'Documentos e termos' },
  '/meus-documentos': { label: 'Meus documentos' },
  '/chat': { label: 'Chat' },
}

/** Telas "mãe" da tela atual, da mais geral para a mais próxima. */
export function autoTrail(pathname: string): TrailItem[] {
  const [slug, ...rest] = pathname.split('/').filter(Boolean)
  if (!slug) return []
  const trail: TrailItem[] = []
  for (let i = 0; i < rest.length - 1; i++) {
    const sub = '/' + rest.slice(0, i + 1).join('/')
    const hit = LABELS[sub]
    if (hit && trail[trail.length - 1]?.label !== hit.label) {
      trail.push({ label: hit.label, href: `/${slug}${hit.href ?? sub}` })
    }
  }
  return trail
}
