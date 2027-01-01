import { hasCategoryQuota } from '@/lib/students/classCapacity'
import { isDirectEnrollmentType } from '@/lib/schools'
import { resolveFormConfig, type FormConfig } from './formConfig'
import { canChooseLeader, choseStudentLeader, missingLeaderContact } from './studentReference'

// O que falta no formulário de aluno, seção por seção. É a mesma regra dos
// campos com * da tela (FormularioInscricao), conferida no servidor: ninguém
// avança, paga nem envia com seção incompleta, e a equipe vê o que falta.
// Respeita a configuração da escola/turma (campos ocultos e opcionais).
// Mudou um campo obrigatório na tela, mude aqui também. O formulário de evento
// por blocos (event_form) tem as próprias regras em eventSubmit.ts.

export type StudentCompletionContext = {
  hidden: Set<string>
  requiredOverrides: Record<string, boolean>
  /** Turma pede a categoria de hospedagem na seção 4. */
  lodging: boolean
  /** Escola tem orientações de hospedagem para aceitar na seção 16. */
  guidelines: boolean
}

type Section = Record<string, unknown>

// A seção 2 não existe mais; a 17 (assinaturas) é conferida à parte.
const FORM_SECTIONS = [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]
const TERMS_COUNT = 10

export const AREAS_AUTOAVALIACAO_KEYS = [
  'liderança', 'obediência', 'vida_devocional', 'facilidade_de_aprender', 'maturidade_pessoal',
  'trabalho_em_equipe', 'habilidade_para_falar_em_público', 'comunicação', 'organização',
  'pontualidade', 'flexibilidade', 'relacionamento_com_autoridade',
  'resolução_de_conflitos', 'capacidade_de_lidar_com_pressão', 'comportamento_em_situações_difíceis',
]

const asSection = (v: unknown): Section | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Section) : null)
const filled = (v: unknown) => typeof v === 'string' && v.trim() !== ''
// Telefone vazio pode chegar só com o código do país ("+55").
const filledPhone = (v: unknown) => typeof v === 'string' && v.replace(/\D/g, '').length > 4

function hasChild(raw: unknown): boolean {
  if (!filled(raw)) return false
  try {
    const rows = JSON.parse(raw as string)
    return Array.isArray(rows) && filled(rows[0]?.nome)
  } catch {
    return true // texto livre de antes da lista existir
  }
}

type ClassRow = { form_config: FormConfig | null } & Parameters<typeof hasCategoryQuota>[0]

export function studentCompletionContext(
  school: { school_type: string | null; form_config: FormConfig | null } | null,
  turma: ClassRow | null,
): StudentCompletionContext {
  const config = resolveFormConfig(school?.form_config, turma?.form_config)
  return {
    hidden: new Set(config.hiddenFields),
    requiredOverrides: config.requiredOverrides,
    lodging: !!turma && isDirectEnrollmentType(school?.school_type) && hasCategoryQuota(turma),
    guidelines: config.lodgingGuidelines.length > 0,
  }
}

/** Campos obrigatórios em branco numa seção (nomes dos campos do formulário). */
export function missingStudentFields(section: number, formData: unknown, ctx: StudentCompletionContext): string[] {
  const { hidden } = ctx
  const fd = asSection(formData) ?? {}
  const s = asSection(fd[`s${section}`]) ?? {}
  const s4 = asSection(fd.s4) ?? {}
  const s5 = asSection(fd.s5) ?? {}
  const visible = (name: string) => !hidden.has(`s${section}.${name}`)
  const need: string[] = []
  // Sempre obrigatórios.
  const req = (...names: string[]) => { for (const n of names) if (!filled(s[n])) need.push(n) }
  const reqPhone = (name: string) => { if (!filledPhone(s[name])) need.push(name) }
  // Configuráveis: a escola pode ocultar ou trocar obrigatório/opcional.
  const isRequired = (name: string, byDefault: boolean) =>
    visible(name) && (ctx.requiredOverrides[`s${section}.${name}`] ?? byDefault)
  const on = (...names: string[]) => { for (const n of names) if (isRequired(n, true)) req(n) }
  const off = (...names: string[]) => { for (const n of names) if (isRequired(n, false)) req(n) }
  const foreigner = s5.is_brasileiro === 'nao'
  const couple = ctx.lodging && s4.categoria_hospedagem === 'casal'

  switch (section) {
    case 1:
      req('nome')
      break
    case 3:
      for (let i = 1; i <= TERMS_COUNT; i++) if (visible(`termo_${i}`)) req(`termo_${i}`)
      req('aceite_termos')
      break
    case 4:
      req('escola')
      on('como_conheceu')
      off('como_conheceu_jocum')
      on('conversou_equipe')
      off('conversou_com_quem')
      on('motivacao')
      if (ctx.lodging) req('categoria_hospedagem')
      on('data_chegada', 'horario_chegada')
      off('data_saida', 'horario_saida', 'base_origem', 'meio_transporte', 'necessidades_acomodacao')
      break
    case 5:
      req('email', 'sexo', 'data_nascimento')
      on('estado_civil')
      if (s.estado_civil === 'casado') {
        if (couple) {
          req('conjuge_nome', 'conjuge_participa_evento')
          if (s.conjuge_participa_evento === 'sim') req('conjuge_data_nascimento')
        } else off('conjuge_nome')
      }
      req('is_brasileiro')
      if (foreigner) req('nacionalidade')
      on('estudando', 'trabalha')
      off('experiencias', 'habilidades')
      if (foreigner) on('passaporte')
      else {
        off('rg', 'cpf', 'passaporte')
        // Ao menos um documento entre os que a escola pede.
        const docs = ['rg', 'cnh', 'cpf', 'passaporte'].filter(visible)
        if (docs.length > 0 && !docs.some(n => filled(s[n])) && !need.some(n => docs.includes(n))) need.push('documento')
      }
      off('servico_militar')
      if (visible('endereco_bloco')) req('cidade', 'estado', 'pais')
      req('emergencia_nome', 'emergencia_parentesco')
      reqPhone('emergencia_telefone')
      break
    case 6:
      on('sobre_voce', 'processo_decisao', 'expectativas', 'motivacoes')
      off('responsabilidades')
      break
    case 7: {
      const civil = s.estado_civil_atual ?? s5.estado_civil
      off('nome_pai', 'nome_mae', 'pais_cristaos')
      on('familia_apoia')
      off('situacao_familiar')
      if (civil === 'casado') {
        off('conjuge_nome_idade', 'conjuge_apoia')
        // Hospedagem de casal já perguntou isso na seção 5.
        if (!couple) off('conjuge_participa')
      }
      if (civil === 'comprometido') off('tempo_compromisso', 'compromisso_apoia', 'situacao_relacional')
      off('tem_filhos')
      if (s.tem_filhos === 'sim') {
        off('filhos_virao')
        if (!visible('filhos_virao') || s.filhos_virao === 'sim') {
          if (visible('filhos_dados') && !hasChild(s.filhos_dados)) need.push('filhos_dados')
          off('filhos_ficam_com')
        }
      }
      break
    }
    case 8:
      req('igreja_nome', 'igreja_cidade', 'tempo_igreja')
      off('tem_ministerio')
      if (s.tem_ministerio === 'sim') {
        off('ministerio_qual', 'ministerio_tempo', 'tem_lideranca')
        if (s.tem_lideranca === 'sim') off('lideranca_cargo')
        off('responsabilidades_igreja')
      }
      if (visible('pastor_bloco')) {
        req('conversou_pastor', 'pastor_nome')
        // Quem escolheu a liderança de uma escola/projeto não precisa do contato do pastor.
        const leaderAnswers = canChooseLeader(hidden) && choseStudentLeader(fd)
        if (!leaderAnswers && !filled(s.pastor_email) && !filledPhone(s.pastor_telefone)) need.push('pastor_email')
      }
      break
    case 9:
      on('ref_nome', 'ref_relacionamento', 'ref_tempo')
      off('ref_crista')
      on('ref_email')
      if (isRequired('ref_telefone', true)) reqPhone('ref_telefone')
      break
    case 10:
      on('teve_historico')
      if (canChooseLeader(hidden) && choseStudentLeader(fd)) {
        need.push(...missingLeaderContact(fd).filter(f => !need.includes(f)))
      }
      break
    case 11:
      req(...AREAS_AUTOAVALIACAO_KEYS.map(k => `autoaval_${k}`))
      req('tempo_convertido', 'conversao', 'vida_deus', 'chamado')
      on('psicologico')
      if (filled(s.psicologico) && s.psicologico !== 'nao') off('diagnostico_emocional')
      off('recuperacao')
      if (s.recuperacao === 'sim') off('recuperacao_detalhes', 'recuperacao_hoje')
      break
    case 12:
      off('saude_geral', 'alergias', 'restricao_alimentar', 'limitacao_fisica', 'cirurgias')
      on('usa_medicamento')
      off('plano_saude')
      break
    case 13:
      on('antecedente', 'pendencia_juridica')
      off('restricao_legal')
      req('decl_verdadeiro', 'decl_compromisso', 'decl_referencias')
      break
    case 14:
      on('apoio_tipo')
      off('ajuda_igreja')
      on('pagar_tudo')
      off('mantenedores')
      on('situacao_financeira')
      off('dividas')
      break
    case 15: {
      const hasDoc = (name: string) => !!asSection(s[name])?.path
      if (!hasDoc('doc_foto')) need.push('doc_foto')
      if (foreigner) {
        if (filled(s5.passaporte) && !hasDoc('doc_passaporte')) need.push('doc_passaporte')
      } else if (!(hasDoc('doc_rg_frente') && hasDoc('doc_rg_verso')) && !['doc_cnh', 'doc_outro_1', 'doc_outro_2'].some(hasDoc)) {
        need.push('doc_identificacao')
      }
      break
    }
    case 16:
      req('maior_18', 'final_verdadeiro', 'final_ciente_avaliacao', 'final_sem_garantia', 'final_autorizo_contato',
        'final_documentos_adicionais', 'aceite_historico_instituicoes')
      if (ctx.guidelines) req('aceite_orientacoes')
      break
  }
  return need
}

export type IncompleteStudentSection = { section: number; started: boolean; missing: string[] }

/** Seções visíveis por concluir, na ordem. Seção nunca salva conta, mesmo sem campo obrigatório. */
export function incompleteStudentSections(formData: unknown, ctx: StudentCompletionContext): IncompleteStudentSection[] {
  const fd = asSection(formData) ?? {}
  return FORM_SECTIONS.filter(n => !ctx.hidden.has(`s${n}.oculto`)).flatMap(section => {
    const started = !!asSection(fd[`s${section}`])
    const missing = missingStudentFields(section, fd, ctx)
    return started && missing.length === 0 ? [] : [{ section, started, missing }]
  })
}
