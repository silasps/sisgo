import { LODGING_ANSWERS } from '@/lib/staff/lodgingAnswer'

// Seções do formulário de obreiro como aparecem na tela da candidatura.
// A posição define a chave no form_data (1ª = s1, 2ª = s2…). Também diz o
// que o lápis de cada seção deixa editar: campos com readOnly ficam de fora,
// options vira select e input: 'date' vira seletor de data.

export type FieldOption = { value: string; label: string }

export type FormField = {
  label: string
  key: string
  type?: 'textarea' | 'institution_schools' | 'languages' | 'warning' | 'date_anos' | 'children'
  options?: FieldOption[]
  input?: 'date'
  readOnly?: boolean
}

export type FormSection = { title: string; fields: FormField[] }

const SIM_NAO: FieldOption[] = [{ value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }]
const SIM_PARCIAL_NAO: FieldOption[] = [{ value: 'sim', label: 'Sim' }, { value: 'parcialmente', label: 'Parcialmente' }, { value: 'nao', label: 'Não' }]
const ESTADO_CIVIL: FieldOption[] = [
  { value: 'solteiro', label: 'Solteiro(a)' }, { value: 'casado', label: 'Casado(a)' },
  { value: 'divorciado', label: 'Divorciado(a)' }, { value: 'viuvo', label: 'Viúvo(a)' },
]

export const SECTIONS: FormSection[] = [
  {
    title: 'E-mail',
    fields: [{ label: 'E-mail', key: 'email' }],
  },
  {
    title: 'Dados pessoais',
    fields: [
      { label: 'Nome completo', key: 'nome' },
      { label: 'Sexo', key: 'sexo', options: [{ value: 'M', label: 'Masculino' }, { value: 'F', label: 'Feminino' }] },
      { label: 'Nascimento', key: 'data_nascimento', input: 'date' },
      { label: 'Estado civil', key: 'estado_civil', options: ESTADO_CIVIL },
      { label: 'Brasileiro(a)?', key: 'is_brasileiro', options: SIM_NAO },
      { label: 'Nacionalidade', key: 'nacionalidade' },
      { label: 'Fluência em português', key: 'fluencia_portugues', options: [{ value: 'basico', label: 'Básico' }, { value: 'intermediario', label: 'Intermediário' }, { value: 'avancado', label: 'Avançado' }, { value: 'fluente', label: 'Fluente' }] },
      { label: 'Escolaridade', key: 'escolaridade', options: [{ value: 'fundamental', label: 'Fundamental' }, { value: 'medio', label: 'Médio' }, { value: 'tecnico', label: 'Técnico' }, { value: 'superior_incompleto', label: 'Superior incompleto' }, { value: 'superior', label: 'Superior' }, { value: 'pos_graduacao', label: 'Pós-graduação' }, { value: 'mestrado', label: 'Mestrado' }] },
      { label: 'Profissão', key: 'profissao' },
      { label: 'Habilidades', key: 'habilidades', type: 'textarea' },
      { label: 'Especialização profissional', key: 'especializacao_profissional' },
      { label: 'Cursos e formações concluídos', key: 'escolas_instituicao', type: 'institution_schools' },
      { label: 'Idiomas', key: 'idiomas', type: 'languages' },
      { label: 'RG', key: 'rg' },
      { label: 'CPF', key: 'cpf' },
      { label: 'Passaporte', key: 'passaporte' },
      { label: 'Países onde morou (últimos 5 anos)', key: 'paises_residencia' },
      { label: 'Nome da mãe', key: 'nome_mae' },
      { label: 'Sem nome da mãe no registro', key: 'nome_mae_nao_consta', options: SIM_NAO },
      { label: 'CEP', key: 'cep' },
      { label: 'Endereço', key: 'endereco' },
      { label: 'Bairro', key: 'bairro' },
      { label: 'Cidade', key: 'cidade' },
      { label: 'Estado', key: 'estado' },
      { label: 'País', key: 'pais' },
      { label: 'Celular', key: 'celular' },
      { label: 'Instagram', key: 'instagram' },
      { label: 'Facebook', key: 'facebook' },
      { label: 'TikTok', key: 'tiktok' },
      { label: 'LinkedIn', key: 'linkedin' },
      { label: 'Emergência — Nome', key: 'emergencia_nome' },
      { label: 'Emergência — Parentesco', key: 'emergencia_parentesco' },
      { label: 'Emergência — Telefone', key: 'emergencia_telefone' },
      { label: 'Emergência — E-mail', key: 'emergencia_email' },
    ],
  },
  {
    title: 'Família',
    fields: [
      { label: 'Estado civil', key: 'estado_civil_atual', options: ESTADO_CIVIL },
      { label: 'Nome do cônjuge', key: 'conjuge_nome' },
      { label: 'Nascimento do cônjuge', key: 'conjuge_nascimento', input: 'date' },
      { label: 'Data do casamento', key: 'data_casamento', type: 'date_anos' },
      { label: 'Não enviou a certidão de casamento — motivo', key: 'certidao_casamento_skip_reason', type: 'warning' },
      { label: 'Cônjuge virá para a base?', key: 'conjuge_vira', options: SIM_NAO },
      { label: 'Tem filhos?', key: 'tem_filhos', options: SIM_NAO },
      { label: 'Filhos', key: 'filhos_dados', type: 'children' },
      { label: 'Filhos virão?', key: 'filhos_virao', options: SIM_NAO },
      { label: 'Filhos moram com a pessoa?', key: 'filhos_moram_com_voce', options: SIM_NAO },
    ],
  },
  {
    title: 'Igreja e vida espiritual',
    fields: [
      { label: 'Igreja', key: 'igreja_nome' },
      { label: 'Cidade da igreja', key: 'igreja_cidade' },
      { label: 'Tempo na igreja', key: 'tempo_igreja' },
      { label: 'Membro oficial?', key: 'membro_oficial', options: SIM_NAO },
      { label: 'Participa de ministério?', key: 'tem_ministerio', options: SIM_NAO },
      { label: 'Qual ministério', key: 'ministerio_qual' },
      { label: 'Tem liderança?', key: 'tem_lideranca', options: SIM_NAO },
      { label: 'Cargo de liderança', key: 'lideranca_cargo' },
      // Só leitura: depois do envio, mudar quem responde é na seção Referências.
      { label: 'Quem responde a recomendação', key: 'referencia_por', readOnly: true, options: [{ value: 'pastor', label: 'Pastor' }, { value: 'lider', label: 'Líder da escola ou projeto mais recente' }] },
      { label: 'Nome do pastor', key: 'pastor_nome' },
      { label: 'Cargo do pastor', key: 'pastor_cargo' },
      { label: 'E-mail do pastor', key: 'pastor_email' },
      { label: 'Telefone do pastor', key: 'pastor_telefone' },
      { label: 'Nome do amigo', key: 'amigo_nome' },
      { label: 'E-mail do amigo', key: 'amigo_email' },
      { label: 'Telefone do amigo', key: 'amigo_telefone' },
      { label: 'Conversou com o pastor?', key: 'conversou_pastor', options: SIM_NAO },
      { label: 'Pastor concorda?', key: 'pastor_concorda', options: SIM_PARCIAL_NAO },
      { label: 'Igreja está ciente?', key: 'igreja_ciente', options: SIM_PARCIAL_NAO },
    ],
  },
  {
    title: 'Experiência recente',
    fields: [
      { label: 'Experiência mais recente', key: 'experiencia_recente_tipo', options: [{ value: 'ja_sirvo', label: 'Já sirvo' }, { value: 'escola', label: 'Escola' }, { value: 'missao', label: 'Missão' }, { value: 'nenhuma', label: 'Nenhuma' }] },
      { label: 'Nome da escola', key: 'escola_nome' },
      { label: 'Período/turma', key: 'escola_periodo' },
      { label: 'Líder da escola', key: 'escola_lider_nome' },
      { label: 'E-mail do líder da escola', key: 'escola_lider_email' },
      { label: 'Telefone do líder da escola', key: 'escola_lider_tel' },
      { label: 'Descrição da experiência missionária', key: 'missao_descricao', type: 'textarea' },
      { label: 'Organização/base', key: 'missao_organizacao' },
      { label: 'Duração', key: 'missao_duracao' },
      { label: 'Líder responsável (missão)', key: 'missao_lider_nome' },
      { label: 'E-mail do líder (missão)', key: 'missao_lider_email' },
      { label: 'Telefone do líder (missão)', key: 'missao_lider_tel' },
      { label: 'Conhece alguém na base?', key: 'conhece_alguem', options: SIM_NAO },
      { label: 'Tipo de vínculo', key: 'vinculo_tipo', options: [{ value: 'parente', label: 'Parente' }, { value: 'conhecido', label: 'Conhecido' }] },
      { label: 'Nome da pessoa', key: 'vinculo_nome' },
      { label: 'Descrição do vínculo', key: 'vinculo_descricao', type: 'textarea' },
    ],
  },
  {
    title: 'Servir na base',
    fields: [
      { label: 'Modalidade de serviço', key: 'modalidade_servico', options: [{ value: 'integral', label: 'Integral' }, { value: 'parcial', label: 'Parcial' }, { value: 'temporario', label: 'Temporário' }] },
      { label: 'Tempo pretendido', key: 'tempo_servico' },
      { label: 'Data prevista de chegada', key: 'data_chegada', input: 'date' },
      { label: 'Vai precisar de hospedagem na base?', key: 'hospedagem_base', options: LODGING_ANSWERS },
      { label: 'Onde vai morar', key: 'hospedagem_onde' },
      { label: 'Ministério escolhido', key: 'ministerio_escolhido', readOnly: true },
      { label: 'Motivação', key: 'motivacao', type: 'textarea' },
    ],
  },
  {
    title: 'Saúde',
    fields: [
      { label: 'Problema de saúde?', key: 'problema_saude', options: SIM_NAO },
      { label: 'Descrição', key: 'problema_saude_descricao', type: 'textarea' },
      { label: 'Limitação física?', key: 'limitacao_fisica', options: SIM_NAO },
      { label: 'Descrição', key: 'limitacao_fisica_descricao', type: 'textarea' },
      { label: 'Remédio controlado?', key: 'remedio_controlado', options: SIM_NAO },
      { label: 'Descrição', key: 'remedio_controlado_descricao', type: 'textarea' },
      { label: 'Alergia?', key: 'tem_alergia', options: SIM_NAO },
      { label: 'Descrição', key: 'alergia_descricao', type: 'textarea' },
    ],
  },
  {
    title: 'Questões jurídicas',
    fields: [
      { label: 'Pendência judicial?', key: 'pendencia_judicial', options: SIM_NAO },
      { label: 'Descrição', key: 'pendencia_judicial_descricao', type: 'textarea' },
    ],
  },
  {
    title: 'Finanças',
    fields: [
      { label: 'Tem apoio financeiro?', key: 'tem_apoio_financeiro', options: SIM_PARCIAL_NAO },
      { label: 'Descrição dos apoios', key: 'apoio_financeiro_descricao', type: 'textarea' },
      { label: 'Situação financeira', key: 'situacao_financeira', type: 'textarea' },
      { label: 'Possui dívidas?', key: 'tem_dividas', options: SIM_NAO },
    ],
  },
]

// Nome dos campos obrigatórios que não têm linha própria nas seções acima.
export const FORM_FIELD_LABEL: Record<string, string> = {
  data_inicio: 'Data de início', data_fim: 'Data de término', projeto_comunidade: 'Projeto para a comunidade',
  readm_endereco_revisado: 'Conferir o endereço', readm_documentos_revisados: 'Conferir os documentos',
  decl_sem_condenacao_menor: 'Declarações', decl_compromisso: 'Declarações', decl_verdadeiro: 'Declarações',
  aceite_lgpd: 'Aceites finais', aceite_historico_instituicoes: 'Aceites finais', maior_18: 'Aceites finais', decl_ciencia_verificacao: 'Aceites finais',
  responsavel_nome: 'Nome do responsável', responsavel_email: 'E-mail do responsável', responsavel_telefone: 'Telefone do responsável',
  doc_foto: 'Foto', doc_rg_frente: 'RG (frente e verso) ou CNH', doc_passaporte: 'Passaporte (arquivo)',
  doc_antecedentes_pf: 'Atestado da Polícia Federal', antecedentes_pf_ajuda_motivo: 'Motivo do pedido de ajuda com o atestado',
  doc_certidao_casamento: 'Certidão de casamento',
  ...Object.fromEntries(SECTIONS.flatMap(s => s.fields.map(f => [f.key, f.label]))),
}
