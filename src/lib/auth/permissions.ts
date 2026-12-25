/**
 * Lógica centralizada de papéis e permissões do SISGO.
 *
 * Todas as verificações de papel devem importar daqui — nunca repita
 * os arrays de strings inline nos componentes.
 *
 * Para adicionar um novo papel: (1) acrescente em `Role`, (2) ajuste os
 * grupos necessários abaixo, (3) adicione ao banco via migration.
 */

// ── Tipo union de todos os papéis do sistema ──────────────────────────────────

export type Role =
  | 'superadmin'
  | 'supervisor_bases'
  | 'admin_base'
  | 'lider_base'
  | 'dh'
  | 'secretaria'
  | 'hospitalidade'
  | 'cozinha'
  | 'manutencao'
  | 'lider_eted'
  | 'obreiro_eted'
  | 'lider_ministerio'
  | 'obreiro_ministerio'
  | 'aluno'
  | 'associado'
  | 'pendente_alocacao'

// ── Grupos de papéis ──────────────────────────────────────────────────────────

/** Papéis com visibilidade gerencial (vê todas as áreas da base) */
export const MANAGEMENT_ROLES: readonly Role[] = [
  'superadmin',
  'admin_base',
  'lider_base',
  'dh',
]

/**
 * Papéis com poder operacional de escrita (aprovar, criar, editar).
 * lider_base é excluído — ele VÊ tudo mas só edita configurações,
 * atribui líderes e gerencia o calendário da base.
 */
export const OPERATIONAL_ROLES: readonly Role[] = [
  'superadmin',
  'admin_base',
  'dh',
]

/** Papéis com acesso ao financeiro geral (lider_base vê mas não edita) */
export const GENERAL_FINANCE_ROLES: readonly Role[] = [
  'superadmin',
  'admin_base',
  'lider_base',
  'secretaria',
]

/** Papéis que podem ESCREVER no financeiro */
export const FINANCE_WRITE_ROLES: readonly Role[] = [
  'superadmin',
  'admin_base',
  'secretaria',
]

/** Papéis com acesso ao perfil individual de uma pessoa (/pessoas/[id]) */
export const PROFILE_ROLES: readonly Role[] = [
  ...MANAGEMENT_ROLES,
  'secretaria',
]

/** Papéis com acesso ao DIRETÓRIO geral da base (/pessoas) — nome, ministério/
 * escola e cargo, sem dado sensível (a lista em si já não expõe CPF, contato
 * pessoal, saúde ou financeiro). O PERFIL individual completo continua
 * restrito a `PROFILE_ROLES` — abrir o diretório pra mais gente não abre o
 * perfil. Líder/obreiro de ministério ou escola entram aqui; o "need to
 * know" de decisão (ex. pendência financeira pra aprovar transferência)
 * já é resolvido à parte no Quadro de Obreiros de cada unidade. */
export const PESSOAS_ROLES: readonly Role[] = [
  ...MANAGEMENT_ROLES,
  'secretaria',
  'hospitalidade',
  'lider_ministerio',
  'obreiro_ministerio',
  'lider_eted',
  'obreiro_eted',
]

/** Papéis com acesso a dados sensíveis de saúde (LGPD — dado sensível) */
export const HEALTH_ROLES: readonly Role[] = MANAGEMENT_ROLES

/**
 * Resumo da pessoa (aba "Resumo" do cadastro, para reunião): só o DH — todos
 * de papel dh, inclusive acumulado ou como função adicional — e o superadmin,
 * para suporte. Liderança e gestão não veem: junta avaliações e pareceres.
 */
export function canSeePersonSummary(roles: readonly string[]) {
  return roles.includes('dh') || roles.includes('superadmin')
}

/** Papéis com acesso ao módulo de cozinha e estoque */
export const KITCHEN_ROLES: readonly Role[] = [
  'superadmin',
  'admin_base',
  'lider_base',
  'secretaria',
  'cozinha',
]

/** Papéis com acesso ao módulo de manutenção */
export const MANUTENCAO_ROLES: readonly Role[] = [
  'superadmin',
  'admin_base',
  'lider_base',
  'manutencao',
]

/** Papéis com acesso ao módulo de hospedagem (gestão de quartos) */
export const HOSPEDAGEM_ROLES: readonly Role[] = [
  'superadmin',
  'admin_base',
  'lider_base',
  'hospitalidade',
]

/** Quem atribui líder de escola/ministério — superadmin, admin_base,
 * lider_base (o carve-out documentado acima em OPERATIONAL_ROLES: lider_base
 * não tem poder operacional geral, mas "atribui líderes" é uma das exceções)
 * e dh — tudo que envolve movimentação/atribuição de pessoas é escopo de DH
 * por decisão do usuário (reverte a exclusão de DH daqui feita em b233b41). */
export const LEADERSHIP_ASSIGNMENT_ROLES: readonly Role[] = [
  'superadmin',
  'admin_base',
  'lider_base',
  'dh',
]

/** Papéis que podem ver o módulo de reservas */
export const RESERVATION_ROLES: readonly Role[] = [
  'superadmin',
  'admin_base',
  'lider_base',
  'dh',
  'hospitalidade',
  'lider_eted',
  'obreiro_eted',
  'aluno',
  'associado',
  'lider_ministerio',
  'obreiro_ministerio',
]

// ── Funções auxiliares ────────────────────────────────────────────────────────

/** Verifica se o papel tem acesso gerencial à base */
export function isManagementRole(role: string): boolean {
  return (MANAGEMENT_ROLES as readonly string[]).includes(role)
}

/** Papéis com poder de escrita operacional (exclui lider_base) */
export function isOperationalManager(role: string): boolean {
  return (OPERATIONAL_ROLES as readonly string[]).includes(role)
}

/** Verifica se o papel pode atribuir liderança de escola/ministério */
export function canAssignLeadership(role: string): boolean {
  return (LEADERSHIP_ASSIGNMENT_ROLES as readonly string[]).includes(role)
}

/** Verifica se o papel tem acesso ao financeiro geral */
export function isGeneralFinanceRole(role: string): boolean {
  return (GENERAL_FINANCE_ROLES as readonly string[]).includes(role)
}

/** Verifica se o papel pode ESCREVER no financeiro */
export function isFinanceWriter(role: string): boolean {
  return (FINANCE_WRITE_ROLES as readonly string[]).includes(role)
}

/** Verifica se o papel tem acesso à cozinha */
export function isKitchenRole(role: string): boolean {
  return (KITCHEN_ROLES as readonly string[]).includes(role)
}

/** Verifica se o papel tem acesso ao módulo de hospedagem */
export function canSeeHospedagem(role: string): boolean {
  return (HOSPEDAGEM_ROLES as readonly string[]).includes(role)
}

/** Verifica se o papel pode ver o módulo de reservas */
export function canSeeReservations(role: string): boolean {
  return (RESERVATION_ROLES as readonly string[]).includes(role)
}

/**
 * Verifica se ALGUMA das roles do usuário (primária + acumuladas) pertence
 * ao grupo de candidatos. Use no lugar das funções acima quando o usuário
 * pode ter funções acumuladas configuradas pelo líder da base.
 */
export function userHasAnyRole(userRoles: string[], candidates: readonly string[]): boolean {
  return userRoles.some(r => (candidates as string[]).includes(r))
}

/** Quem pode corrigir/preencher os dados do formulário de inscrição de
 *  obreiro (lápis de cada seção e a tela "Preencher / editar formulário").
 *  Decisão do usuário (2026-12-23): só o DH — os demais que têm acesso à
 *  candidatura (líder do ministério/escola, liderança da base) só visualizam.
 *  superadmin entra por ser o dono do sistema. */
export const STAFF_APPLICATION_EDIT_ROLES: readonly Role[] = ['superadmin', 'dh']

export function canEditStaffApplicationData(role: string): boolean {
  return (STAFF_APPLICATION_EDIT_ROLES as readonly string[]).includes(role)
}
