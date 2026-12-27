// Documentos da instituição (migration 203): tipos sugeridos, tópicos-guia e
// formatos. Sem nada de servidor aqui (usado também nas telas). Os textos são
// genéricos: o conteúdo de cada instituição fica no banco.

export type DocAudience = 'obreiro' | 'aluno_escola' | 'aluno_seminario'
export type DocFormat = 'secoes' | 'pdf'
/** De quem é o compromisso daquela seção. */
export type SectionSide = 'ambos' | 'pessoa' | 'instituicao'
export type DocSection = { title: string; body: string; side: SectionSide }
export type DocStatus = 'assinado' | 'conversa' | 'pendente'

export const AUDIENCE_LABELS: Record<DocAudience, string> = {
  obreiro: 'Obreiros',
  aluno_escola: 'Alunos de escola',
  aluno_seminario: 'Alunos de curso curto (seminário)',
}
export const AUDIENCES = Object.keys(AUDIENCE_LABELS) as DocAudience[]

/** Trecho que a instituição ainda precisa preencher: impede publicar. */
export const CONFIRM_MARK = '[confirmar]'

type Topic = { title: string; hint: string; side?: SectionSide }
export type DocKind = {
  kind: string
  label: string
  description: string
  audience: DocAudience[]
  topics: Topic[]
  declarations: string[]
}

export const DOC_KINDS: DocKind[] = [
  {
    kind: 'termo_voluntariado',
    label: 'Termo de voluntariado',
    description: 'O que a instituição espera da pessoa e o que assume com ela. A lei do voluntariado pede esse termo.',
    audience: ['obreiro'],
    topics: [
      { title: 'Natureza do serviço', hint: 'Que atividade a pessoa vai fazer, onde e em que condições? Deixe claro que é serviço voluntário, sem salário nem vínculo de emprego (Lei 9.608/1998).' },
      { title: 'O que cremos e praticamos', hint: 'Quais valores e práticas a pessoa precisa conhecer antes de entrar?' },
      { title: 'O que se espera de você', hint: 'Reuniões, escala, contribuição financeira, conduta, convivência…', side: 'pessoa' },
      { title: 'O que a instituição assume com você', hint: 'Acompanhamento, apoio, direito de ser ouvido, cuidado com os dados pessoais…', side: 'instituicao' },
      { title: 'Despesas e reembolso', hint: 'O que é reembolsado e quem precisa autorizar antes?' },
      { title: 'Saída e disciplina', hint: 'Como a pessoa encerra o serviço? Quais são as etapas quando há um problema de conduta?' },
    ],
    declarations: [
      'Li e entendi este termo.',
      'Sei o que é esperado de mim e o que posso esperar da instituição.',
      'Sei que o serviço é voluntário, sem salário e sem vínculo de emprego.',
    ],
  },
  {
    kind: 'manual',
    label: 'Manual',
    description: 'Como a instituição funciona: requisitos, áreas, moradia, direitos e deveres.',
    audience: ['obreiro'],
    topics: [
      { title: 'Quem somos', hint: 'História, visão e missão em poucas linhas.' },
      { title: 'Requisitos para servir aqui', hint: 'O que a pessoa precisa ter ou ter feito?' },
      { title: 'Como funcionam as áreas', hint: 'Quem lidera, quem decide, como falar com cada um?' },
      { title: 'Responsabilidade financeira', hint: 'Contribuição, prazo e o que acontece em caso de atraso.', side: 'pessoa' },
      { title: 'Direitos de quem serve', hint: 'A que apoio e a que recurso a pessoa tem direito?', side: 'instituicao' },
      { title: 'Disciplina', hint: 'Quais são os passos quando uma regra é quebrada?' },
    ],
    declarations: ['Li e entendi o manual.', 'Comprometo-me a seguir o que está no manual.'],
  },
  {
    kind: 'protecao_crianca',
    label: 'Proteção à criança e ao adolescente',
    description: 'Regras de conduta com menores e o que fazer diante de uma suspeita.',
    audience: ['obreiro', 'aluno_escola', 'aluno_seminario'],
    topics: [
      { title: 'Nosso compromisso', hint: 'O que a instituição defende sobre a proteção de crianças e adolescentes?', side: 'instituicao' },
      { title: 'Conduta com crianças e adolescentes', hint: 'O que é permitido e o que não é (ficar sozinho com menor, contato físico, transporte, fotos)?', side: 'pessoa' },
      { title: 'O que fazer diante de uma suspeita', hint: 'A quem avisar? O ECA (art. 13) pede que a suspeita seja comunicada ao Conselho Tutelar.' },
      { title: 'Imagem e privacidade', hint: 'Quando é permitido fotografar ou publicar?' },
    ],
    declarations: [
      'Li e entendi as normas de proteção de crianças e adolescentes.',
      'Vou agir dentro destas normas.',
      'Nunca estive envolvido em caso de abuso físico ou sexual contra criança ou adolescente.',
      'Entendo que qualquer reclamação ou acusação contra mim será investigada pelas autoridades apropriadas.',
    ],
  },
  {
    kind: 'convivencia',
    label: 'Convivência, horários e espaços',
    description: 'O dia a dia: horários, alojamentos, onde entrar, relacionamentos e danos.',
    audience: ['obreiro', 'aluno_escola'],
    topics: [
      { title: 'Horários', hint: 'Reuniões, refeições e horário de silêncio.' },
      { title: 'Onde entrar e onde não entrar', hint: 'Quais espaços são livres, quais precisam de autorização e quais são restritos?' },
      { title: 'Respeito aos alojamentos', hint: 'Quem pode entrar, visitas, limpeza e barulho.' },
      { title: 'Relacionamentos', hint: 'O que a instituição orienta sobre amizade, namoro e casamento?' },
      { title: 'Se algo for danificado', hint: 'A quem avisar, em quanto tempo, e quem repara?' },
      { title: 'Regras comuns', hint: 'Bebida, cigarro, drogas, som, animais, uso de equipamentos…' },
    ],
    declarations: ['Li e entendi as regras de convivência.', 'Comprometo-me a respeitar os horários, os espaços e as pessoas.'],
  },
  {
    kind: 'crencas_valores',
    label: 'Crenças e valores',
    description: 'O que a instituição crê e pratica.',
    audience: ['obreiro'],
    topics: [
      { title: 'O que cremos', hint: 'A declaração de fé ou os princípios da instituição.' },
      { title: 'O que praticamos', hint: 'Como esses princípios aparecem no dia a dia?' },
    ],
    declarations: ['Li e conheço as crenças e os valores da instituição.'],
  },
  {
    kind: 'outro',
    label: 'Outro documento',
    description: 'Qualquer outro termo ou regra que a pessoa precise ler.',
    audience: ['obreiro'],
    topics: [],
    declarations: ['Li e concordo com este documento.'],
  },
]

export const getDocKind = (kind: string): DocKind => DOC_KINDS.find(k => k.kind === kind) ?? DOC_KINDS[DOC_KINDS.length - 1]

export const SIDE_LABELS: Record<SectionSide, string> = {
  ambos: 'Vale para os dois',
  pessoa: 'Compromisso de quem serve ou estuda',
  instituicao: 'Compromisso da instituição',
}

export function normalizeSections(raw: unknown): DocSection[] {
  if (!Array.isArray(raw)) return []
  return raw.map(r => {
    const s = (r ?? {}) as Partial<DocSection>
    const side: SectionSide = s.side === 'pessoa' || s.side === 'instituicao' ? s.side : 'ambos'
    return { title: String(s.title ?? '').trim(), body: String(s.body ?? '').trim(), side }
  }).filter(s => s.title || s.body)
}

export function normalizeDeclarations(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map(d => String(d ?? '').trim()).filter(Boolean) : []
}

/** Escolas: curso curto (seminário) à parte; evento não assina documentos. */
export function audienceForSchoolType(type: string | null | undefined): DocAudience | null {
  if (type === 'evento') return null
  return type === 'seminario' ? 'aluno_seminario' : 'aluno_escola'
}

/** "a1b2c3…" → "A1B2-C3D4-E5F6-7890", para conferir no comprovante. */
export function shortCode(hash: string | null | undefined): string {
  return (hash ?? '').slice(0, 16).toUpperCase().match(/.{1,4}/g)?.join('-') ?? ''
}
