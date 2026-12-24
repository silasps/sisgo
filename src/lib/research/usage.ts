// Medição de uso do sistema, sem dados pessoais (migration 194). Ver a seção
// "Princípios de tela" do CLAUDE.md e o estudo linkado lá.

/** Grupo de papel: o que se guarda no lugar de quem fez (nunca o usuário). */
export type RoleGroup = 'gestao' | 'dh' | 'lideranca' | 'operacao' | 'obreiro' | 'aluno' | 'outro'

export const ROLE_GROUP_LABEL: Record<RoleGroup, string> = {
  gestao: 'Gestão',
  dh: 'DH',
  lideranca: 'Liderança de unidade',
  operacao: 'Operação',
  obreiro: 'Obreiros',
  aluno: 'Alunos',
  outro: 'Outros',
}

export function roleGroup(role: string | null | undefined): RoleGroup {
  switch (role) {
    case 'superadmin': case 'supervisor_bases': case 'admin_base': case 'lider_base': return 'gestao'
    case 'dh': return 'dh'
    case 'lider_eted': case 'lider_ministerio': return 'lideranca'
    case 'secretaria': case 'hospitalidade': case 'cozinha': case 'manutencao': return 'operacao'
    case 'obreiro_eted': case 'obreiro_ministerio': return 'obreiro'
    case 'aluno': case 'associado': return 'aluno'
    default: return 'outro'
  }
}

/** Trimestre do questionário: "2026-T4". */
export function currentPeriod(date = new Date()): string {
  const local = new Date(date.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
  return `${local.getFullYear()}-T${Math.floor(local.getMonth() / 3) + 1}`
}

export function periodLabel(period: string): string {
  const [year, q] = period.split('-T')
  return `${q}º trimestre de ${year}`
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isIdSegment(seg: string): boolean {
  if (UUID.test(seg) || /^\d+$/.test(seg)) return true
  // Tokens (links pessoais, códigos curtos): longos e com dígito. Nomes de
  // rota do sistema não têm dígito.
  return seg.length >= 16 && /\d/.test(seg) && /^[A-Za-z0-9_-]+$/.test(seg)
}

/**
 * "/jocum-x/escolas/<uuid>/turmas/<uuid>/alunos" → "/escolas/[id]/turmas/[id]/alunos".
 * Tira a organização e os ids (não interessa QUAL escola, só QUE tela), e
 * mantém o ?tab= quando ele troca a tela (ex.: /pessoas?tab=alunos).
 */
export function normalizeRoute(pathname: string, tab?: string | null): string | null {
  const parts = pathname.split('/').filter(Boolean)
  if (parts.length < 1) return null
  parts.shift()
  if (parts.some(p => !/^[A-Za-z0-9_.\-[\]]+$/.test(p))) return null
  const route = '/' + parts.map(p => (isIdSegment(p) ? '[id]' : p)).join('/')
  const cleanTab = tab && /^[a-z0-9_-]{1,30}$/i.test(tab) ? tab : null
  return (cleanTab ? `${route}?tab=${cleanTab}` : route).slice(0, 200)
}

// ── Questionário SUS (System Usability Scale, Brooke 1986) ──────────────────
// As 10 frases padrão, na tradução brasileira mais usada, com "o sistema"
// trocado por "o SISGO". Ímpares são positivas, pares negativas.

export const SUS_ITEMS = [
  'Eu acho que gostaria de usar o SISGO com frequência.',
  'Eu achei o SISGO desnecessariamente complexo.',
  'Eu achei o SISGO fácil de usar.',
  'Eu acho que precisaria da ajuda de alguém da parte técnica para conseguir usar o SISGO.',
  'Eu achei que as várias funções do SISGO estão bem integradas.',
  'Eu achei que o SISGO tem muita coisa inconsistente.',
  'Eu imagino que a maioria das pessoas aprenderia a usar o SISGO rapidamente.',
  'Eu achei o SISGO muito trabalhoso de usar.',
  'Eu me senti muito confiante usando o SISGO.',
  'Eu precisei aprender muitas coisas antes de conseguir usar o SISGO.',
] as const

export const SUS_SCALE = ['Discordo totalmente', 'Discordo', 'Neutro', 'Concordo', 'Concordo totalmente'] as const

/** Nota de 0 a 100: ímpares (resposta − 1), pares (5 − resposta), soma × 2,5. */
export function susScore(answers: number[]): number | null {
  if (answers.length !== 10 || answers.some(a => !Number.isInteger(a) || a < 1 || a > 5)) return null
  const sum = answers.reduce((acc, a, i) => acc + (i % 2 === 0 ? a - 1 : 5 - a), 0)
  return sum * 2.5
}

/** Leitura da nota pela referência de Sauro (média de mercado = 68). */
export function susVerdict(score: number): { label: string; tone: 'good' | 'ok' | 'bad' } {
  if (score >= 80) return { label: 'Entre os melhores do mercado (80 ou mais)', tone: 'good' }
  if (score >= 68) return { label: 'Acima da média de mercado (68)', tone: 'ok' }
  return { label: 'Abaixo da média de mercado (68)', tone: 'bad' }
}

/** Papéis que respondem ao questionário (mais quem lidera alguma unidade). */
export const SURVEY_ROLES = ['superadmin', 'supervisor_bases', 'admin_base', 'lider_base', 'dh', 'lider_eted', 'lider_ministerio']

/** Grupos com menos respostas que isso não aparecem separados (anonimato). */
export const MIN_GROUP_SIZE = 3
