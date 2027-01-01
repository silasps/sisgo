// Como mostrar as respostas dos formulários de referência (pastor,
// liderança, amigo, responsável). Usado na inscrição do obreiro e no Resumo
// da pessoa (aba do DH).

function capitalizeFirst(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

// As respostas de referência (pastor/liderança/amigo/responsável) são
// despejadas direto das chaves do form_data — sem prefixo do tipo de
// referência nem maiúscula inicial fica ilegível ("pastor nome", "carater").
// Pra chaves cujo nome bruto não deixa claro o que a pergunta pedia (ex.:
// "autoridade"), um título mais descritivo é usado em vez de só capitalizar.
export const REF_FIELD_PREFIXES = ['pastor_', 'lideranca_', 'amigo_', 'responsavel_']

export const REF_FIELD_LABELS: Record<string, string> = {
  nome: 'Nome',
  cargo: 'Cargo / função',
  igreja: 'Igreja / ministério / base',
  cidade: 'Cidade da igreja / ministério / base',
  email: 'E-mail',
  ref_nome: 'Nome',
  ref_email: 'E-mail',
  nome_confirma: 'Nome do responsável',
  funcao: 'Cargo/função durante o período',
  periodo: 'Período em que acompanhou',
  tempo_conhece: 'Há quanto tempo conhece o(a) candidato(a)',
  como_conheceu: 'Como se conheceram',
  crista: 'É cristão(ã)?',
  parentesco: 'Parentesco',
  carater: 'Caráter e maturidade',
  responsabilidade: 'Responsabilidade e comprometimento',
  autoridade: 'Resposta a autoridade e correção',
  pontos_fortes: 'Pontos fortes',
  areas_crescimento: 'Áreas de crescimento',
  areas_atencao: 'Dificuldade relacional, emocional ou de conduta',
  sob_pressao: 'Comportamento sob pressão ou conflito',
  relacionamentos: 'Relacionamento com outras pessoas',
  dificuldades: 'Conhece alguma dificuldade relacional, emocional ou de caráter?',
  dificuldades_detalhe: 'Descrição da dificuldade',
  conduta_menores: 'Conhece alguma conduta inadequada envolvendo crianças/adolescentes?',
  conduta_menores_detalhe: 'Detalhes da preocupação',
  recomenda: 'Recomenda o(a) candidato(a)?',
  apoia: 'Libera e dá a bênção para participar?',
  observacoes: 'Observações adicionais',
}

// Alerta de conduta com menores: o OK do DH exige consideração por escrito.
export function hasMinorsConductAlert(data: unknown): boolean {
  return (data as { conduta_menores?: unknown } | null)?.conduta_menores === 'tem_preocupacao'
}

export function formatRefFieldLabel(key: string): string {
  const prefix = REF_FIELD_PREFIXES.find(p => key.startsWith(p))
  const stripped = prefix ? key.slice(prefix.length) : key
  return REF_FIELD_LABELS[stripped] ?? capitalizeFirst(stripped.replace(/_/g, ' '))
}

// Ordem das perguntas tal como aparecem no formulário de referência
// (FormularioReferencia.tsx) — Object.entries(form_data) segue a ordem de
// inserção do JSON salvo, que não bate com a ordem visual do formulário.
export const REF_FIELD_ORDER = {
  pastor: ['pastor_nome', 'pastor_cargo', 'pastor_igreja', 'pastor_cidade', 'tempo_conhece', 'pastor_email', 'pastor_telefone', 'carater', 'responsabilidade', 'autoridade', 'dificuldades', 'dificuldades_detalhe', 'recomenda', 'observacoes', 'apoia', 'conduta_menores', 'conduta_menores_detalhe'],
  lideranca: ['lideranca_funcao', 'lideranca_periodo', 'carater', 'pontos_fortes', 'areas_atencao', 'recomenda', 'observacoes', 'conduta_menores', 'conduta_menores_detalhe'],
  amigo: ['ref_nome', 'como_conheceu', 'tempo_conhece', 'crista', 'ref_email', 'ref_telefone', 'carater', 'pontos_fortes', 'areas_crescimento', 'sob_pressao', 'relacionamentos', 'recomenda', 'observacoes', 'conduta_menores', 'conduta_menores_detalhe'],
  responsavel: ['responsavel_nome_confirma', 'parentesco', 'observacoes'],
} as const

export const REF_FIELD_SKIP = new Set(['decl_verdadeiro', 'decl_autorizacao', 'pastor_telefone_country', 'ref_telefone_country', 'resolvido_manualmente', 'resolvido_por', 'resolvido_em'])

export function orderedRefEntries(data: Record<string, unknown>, order: readonly string[]): [string, unknown][] {
  const seen = new Set<string>()
  const ordered: [string, unknown][] = []
  for (const key of order) {
    if (key in data) { ordered.push([key, data[key]]); seen.add(key) }
  }
  for (const [key, value] of Object.entries(data)) {
    if (!seen.has(key) && !REF_FIELD_SKIP.has(key)) ordered.push([key, value])
  }
  return ordered
}

// Opções gravadas como código no form_data (FormularioReferencia.tsx).
const REF_VALUE_LABELS: Record<string, string> = {
  sem_preocupacao: 'Não, sem preocupação',
  tem_preocupacao: 'Sim, marcou que tem preocupação',
  sim_ressalvas: 'Sim, com ressalvas',
  nao: 'Não',
  mae: 'Mãe',
}

export function formatRefFieldValue(value: string): string {
  return REF_VALUE_LABELS[value] ?? capitalizeFirst(value)
}
