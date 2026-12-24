// Teste de navegação (tree testing) do menu — decisão do estudo de clareza
// (2026-12): antes de mexer no menu lateral, ver se as pessoas acham as
// coisas. Cada participante recebe UMA das árvores (a atual ou a proposta,
// alternando) e as mesmas tarefas; a árvore é só texto, sem o visual do
// sistema, como manda o método (NN/g, card sorting × tree testing).
//
// Ids iguais nas duas árvores = a mesma tela, então a resposta certa de
// cada tarefa vale para as duas.

export type TreeNode = { id: string; label: string; children?: TreeNode[] }
export type TreeKey = 'atual' | 'proposta'

export const TREE_STUDY = 'menu-2026-12'

export const TREE_LABEL: Record<TreeKey, string> = {
  atual: 'Menu atual',
  proposta: 'Menu proposto (áreas com abas)',
}

const n = (id: string, label: string, children?: TreeNode[]): TreeNode => (children ? { id, label, children } : { id, label })

// Partes iguais nas duas árvores.
const topo: TreeNode[] = [
  n('inicio', 'Início'),
  n('calendario', 'Calendário'),
  n('pendentes', 'Pendentes'),
  n('processos', 'Processos'),
  n('balanco', 'Balanço'),
  n('chat', 'Chat'),
]

const pessoasETimes = n('sec-pessoas', 'Pessoas & Times', [
  n('comunicacao', 'Comunicação'),
  n('pessoas', 'Pessoas', [
    n('pessoas-lista', 'Lista de pessoas'),
    n('pessoas-emergencia', 'Emergência'),
    n('pessoas-relatorios', 'Relatórios'),
    n('pessoas-importar', 'Importar'),
  ]),
  n('presenca', 'Presença'),
  n('escolas', 'Escolas', [
    n('escola-dts', 'DTS', [
      n('escola-geral', 'Geral'),
      n('escola-turmas', 'Turmas', [
        n('turma', 'DTS 2026/2', [
          n('turma-geral', 'Turma'),
          n('turma-inscricoes', 'Inscrições'),
          n('turma-participantes', 'Participantes'),
          n('turma-presencas', 'Presenças'),
          n('turma-formulario', 'Formulário'),
        ]),
      ]),
      n('escola-participantes', 'Participantes'),
      n('escola-equipe', 'Quadro de Obreiros'),
      n('escola-tarefas', 'Tarefas'),
      n('escola-balanco', 'Balanço'),
      n('escola-config', 'Configurações'),
    ]),
  ]),
  n('inscricoes', 'Inscrições'),
  n('eventos', 'Eventos', [
    n('evento', 'Conferência de Missões', [
      n('evento-painel', 'Painel'),
      n('evento-participantes', 'Participantes'),
      n('evento-checkin', 'Check-in'),
      n('evento-formulario', 'Formulário'),
      n('evento-config', 'Configurar'),
    ]),
  ]),
  n('ministerios', 'Ministérios', [
    n('min-comunicacao', 'Comunicação', [
      n('min-chat', 'Chat'),
      n('min-equipe', 'Quadro de Obreiros'),
      n('min-tarefas', 'Tarefas'),
      n('min-balanco', 'Balanço'),
    ]),
  ]),
])

const meuEspaco = n('sec-meu', 'Meu espaço', [
  n('refeicoes', 'Minhas refeições'),
  n('minhas-contas', 'Minhas contas'),
  n('minha-lavanderia', 'Minha lavanderia'),
  n('carteirinha', 'Minha carteirinha'),
])

export const TREES: Record<TreeKey, TreeNode[]> = {
  // Como o menu da gestão está hoje (grupos do menu lateral; as subtelas do
  // Financeiro abrem por links dentro da tela Financeiro).
  atual: [
    ...topo,
    pessoasETimes,
    n('sec-hosp', 'Hospedagem', [
      n('reservas', 'Reservas'),
      n('hospedagem', 'Hospedagem'),
      n('hosp-professores', 'Professor Visitante'),
      n('hosp-quartos', 'Quartos'),
      n('hosp-lavanderia', 'Lavanderia'),
    ]),
    n('sec-cozinha', 'Cozinha', [
      n('cozinha', 'Cozinha'),
      n('cozinha-estoque', 'Estoque'),
      n('cozinha-receitas', 'Receitas'),
    ]),
    n('solicitacoes', 'Solicitações'),
    n('sec-manut', 'Manutenção', [
      n('manut-estoque', 'Est. Manutenção'),
    ]),
    n('sec-fin', 'Financeiro', [
      n('financeiro', 'Financeiro', [
        n('fin-cobrancas', 'Cobranças'),
        n('fin-contas', 'Contas a pagar'),
        n('fin-relatorios', 'Relatórios'),
        n('fin-tabela', 'Tabela de valores'),
        n('fin-config', 'Configurações de pagamento'),
      ]),
      n('caixa', 'Caixa da área'),
    ]),
    meuEspaco,
    n('configuracoes', 'Configurações'),
  ],
  // Proposta do estudo: cada área vira um item com abas.
  proposta: [
    ...topo,
    pessoasETimes,
    n('area-hosp', 'Hospedagem', [
      n('hospedagem', 'Visão geral'),
      n('reservas', 'Reservas'),
      n('hosp-quartos', 'Quartos'),
      n('hosp-professores', 'Professor Visitante'),
      n('hosp-lavanderia', 'Lavanderia'),
    ]),
    n('area-cozinha', 'Cozinha', [
      n('cozinha', 'Refeições'),
      n('cozinha-estoque', 'Estoque'),
      n('cozinha-receitas', 'Receitas'),
    ]),
    n('area-manut', 'Solicitações', [
      n('solicitacoes', 'Solicitações'),
      n('manut-estoque', 'Estoque da manutenção'),
    ]),
    n('area-fin', 'Financeiro', [
      n('financeiro', 'Visão geral'),
      n('fin-cobrancas', 'Cobranças'),
      n('fin-contas', 'Contas a pagar'),
      n('fin-relatorios', 'Relatórios'),
      n('fin-tabela', 'Tabela de valores'),
      n('fin-config', 'Configurações'),
      n('caixa', 'Caixa da área'),
    ]),
    meuEspaco,
    n('configuracoes', 'Configurações'),
  ],
}

export type TreeTask = { id: string; text: string; targets: string[] }

/** Tarefas do dia a dia; `targets` = telas que resolvem (qualquer uma conta como acerto). */
export const TREE_TASKS: TreeTask[] = [
  { id: 'aprovados-turma', text: 'Ver quem já foi aprovado na turma DTS 2026/2.', targets: ['turma-participantes', 'escola-participantes'] },
  { id: 'aprovar-candidatos', text: 'Aprovar as pessoas que se inscreveram nessa mesma turma.', targets: ['turma-inscricoes', 'inscricoes'] },
  { id: 'checkin-evento', text: 'Abrir o check-in da Conferência de Missões no dia do evento.', targets: ['evento-checkin'] },
  { id: 'candidatos-ministerio', text: 'Acompanhar quem está se candidatando para servir no ministério de Comunicação.', targets: ['min-equipe', 'inscricoes'] },
  { id: 'novo-quarto', text: 'Cadastrar um quarto novo na casa de hóspedes.', targets: ['hosp-quartos'] },
  { id: 'conserto', text: 'Pedir o conserto de um chuveiro que queimou.', targets: ['solicitacoes'] },
  { id: 'estoque-arroz', text: 'Conferir quanto arroz ainda tem na cozinha.', targets: ['cozinha-estoque'] },
  { id: 'cobrancas-aluno', text: 'Ver as cobranças em aberto de um aluno.', targets: ['fin-cobrancas', 'pessoas-lista'] },
]

/** Caminho de rótulos até um nó ("Pessoas & Times › Escolas › DTS"), para os resultados. */
export function nodePath(tree: TreeNode[], id: string): string | null {
  for (const node of tree) {
    if (node.id === id) return node.label
    if (node.children) {
      const sub = nodePath(node.children, id)
      if (sub) return `${node.label} › ${sub}`
    }
  }
  return null
}

/** Ids dos ancestrais de um nó (para medir se a pessoa foi direto). */
export function ancestorIds(tree: TreeNode[], id: string, trail: string[] = []): string[] | null {
  for (const node of tree) {
    if (node.id === id) return trail
    if (node.children) {
      const found = ancestorIds(node.children, id, [...trail, node.id])
      if (found) return found
    }
  }
  return null
}
