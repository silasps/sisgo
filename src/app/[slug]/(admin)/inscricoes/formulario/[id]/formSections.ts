// Seções do formulário de aluno como aparecem na tela da inscrição. `key` é
// a seção no form_data (a numeração pula s2/s3, que são de outras etapas).
// Também diz o que o lápis de cada seção deixa editar: options vira select e
// input vira seletor de data/hora.

export type FieldOption = { value: string; label: string }

// hideEmpty: campo que só existe em alguns formulários (ex: hospedagem de
// evento) — vazio, não aparece, em vez de "não informado" em toda inscrição
// de escola. valueLabels: troca o valor gravado por um rótulo legível.
export type FormField = {
  label: string
  key: string
  type?: 'textarea' | 'radio' | 'date_anos' | 'children' | 'historico_lista'
  hideEmpty?: boolean
  valueLabels?: Record<string, string>
  options?: FieldOption[]
  input?: 'date' | 'time'
}

export type FormSection = { key: string; title: string; fields: FormField[] }

const SIM_NAO: FieldOption[] = [{ value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }]
const SIM_PARCIAL_NAO: FieldOption[] = [{ value: 'sim', label: 'Sim' }, { value: 'parcialmente', label: 'Parcialmente' }, { value: 'nao', label: 'Não' }]
const ESTADO_CIVIL: FieldOption[] = [
  { value: 'solteiro', label: 'Solteiro(a)' }, { value: 'casado', label: 'Casado(a)' }, { value: 'comprometido', label: 'Comprometido(a)' },
  { value: 'divorciado', label: 'Divorciado(a)' }, { value: 'viuvo', label: 'Viúvo(a)' },
]
const FLUENCIA_IDIOMA: FieldOption[] = [
  { value: 'nativo', label: 'Nativo' }, { value: 'fluente', label: 'Fluente' }, { value: 'avancado', label: 'Avançado' },
  { value: 'intermediario', label: 'Intermediário' }, { value: 'basico', label: 'Básico' }, { value: 'nao_falo', label: 'Não falo' },
]

export const SECTIONS: FormSection[] = [
  {
    key: 's1', title: 'Identificação inicial',
    fields: [{ label: 'Nome completo', key: 'nome' }],
  },
  {
    key: 's4', title: 'Escola de interesse',
    fields: [
      { label: 'Escola', key: 'escola' },
      { label: 'Turma', key: 'turma' },
      { label: 'Como conheceu', key: 'como_conheceu', options: [{ value: 'indicacao', label: 'Indicação' }, { value: 'redes_sociais', label: 'Redes sociais' }, { value: 'site', label: 'Site' }, { value: 'evento', label: 'Evento' }, { value: 'church', label: 'Igreja' }, { value: 'outro', label: 'Outro' }] },
      { label: 'Como conheceu a organização', key: 'como_conheceu_jocum' },
      { label: 'Conversou com alguém da escola?', key: 'conversou_equipe', options: SIM_NAO },
      { label: 'Com quem conversou', key: 'conversou_com_quem' },
      { label: 'Motivação', key: 'motivacao', type: 'textarea' },
      { label: 'Categoria de hospedagem', key: 'categoria_hospedagem', hideEmpty: true,
        valueLabels: { masculina: 'Masculina', feminina: 'Feminina', casal: 'Casal sem filhos (2 pessoas)' } },
      { label: 'Data de chegada', key: 'data_chegada', input: 'date' },
      { label: 'Horário de chegada', key: 'horario_chegada', input: 'time' },
      { label: 'Data de saída', key: 'data_saida', input: 'date' },
      { label: 'Horário de saída', key: 'horario_saida', input: 'time' },
      { label: 'De qual base vem', key: 'base_origem', hideEmpty: true },
      { label: 'Meio de transporte', key: 'meio_transporte', hideEmpty: true },
      { label: 'Necessidades especiais de acomodação', key: 'necessidades_acomodacao', type: 'textarea', hideEmpty: true },
    ],
  },
  {
    key: 's5', title: 'Informações pessoais',
    fields: [
      { label: 'Sexo', key: 'sexo', options: [{ value: 'M', label: 'Masculino' }, { value: 'F', label: 'Feminino' }] },
      { label: 'Nascimento', key: 'data_nascimento', input: 'date' },
      { label: 'Estado civil', key: 'estado_civil', options: ESTADO_CIVIL },
      { label: 'Nome do cônjuge', key: 'conjuge_nome', hideEmpty: true },
      { label: 'Cônjuge participa do evento?', key: 'conjuge_participa_evento', hideEmpty: true,
        valueLabels: { sim: 'Sim — vira participante na aprovação', nao: 'Não — só se hospeda junto' } },
      { label: 'Nascimento do cônjuge', key: 'conjuge_data_nascimento', input: 'date', hideEmpty: true },
      { label: 'E-mail do cônjuge', key: 'conjuge_email', hideEmpty: true },
      { label: 'Celular do cônjuge', key: 'conjuge_celular', hideEmpty: true },
      { label: 'Brasileiro(a)?', key: 'is_brasileiro', options: SIM_NAO },
      { label: 'Nacionalidade', key: 'nacionalidade' },
      { label: 'Fluência em português', key: 'fluencia_portugues', options: [{ value: 'basico', label: 'Básico' }, { value: 'intermediario', label: 'Intermediário' }, { value: 'avancado', label: 'Avançado' }, { value: 'fluente', label: 'Fluente' }] },
      { label: 'Idioma de comunicação preferido', key: 'idioma_preferencia_comunicacao', options: [{ value: 'portugues', label: 'Português' }, { value: 'ingles', label: 'Inglês' }, { value: 'espanhol', label: 'Espanhol' }, { value: 'outro', label: 'Outro' }] },
      { label: 'Formação', key: 'formacao' },
      { label: 'Estudando atualmente?', key: 'estudando', options: SIM_NAO },
      { label: 'Curso atual', key: 'curso_atual' },
      { label: 'Profissão', key: 'profissao' },
      { label: 'Trabalha atualmente?', key: 'trabalha', options: SIM_NAO },
      { label: 'Experiências', key: 'experiencias', type: 'textarea' },
      { label: 'Habilidades', key: 'habilidades', type: 'textarea' },
      { label: 'Português', key: 'idioma_português', options: FLUENCIA_IDIOMA },
      { label: 'Inglês', key: 'idioma_inglês', options: FLUENCIA_IDIOMA },
      { label: 'Espanhol', key: 'idioma_espanhol', options: FLUENCIA_IDIOMA },
      { label: 'Outro idioma', key: 'outro_idioma' },
      { label: 'RG', key: 'rg' },
      { label: 'CPF', key: 'cpf' },
      { label: 'Passaporte', key: 'passaporte' },
      { label: 'Serviço militar', key: 'servico_militar', options: [{ value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }, { value: 'nao_aplicavel', label: 'Não se aplica' }] },
      { label: 'CEP', key: 'cep' },
      { label: 'Endereço', key: 'endereco' },
      { label: 'Bairro', key: 'bairro' },
      { label: 'Cidade', key: 'cidade' },
      { label: 'Estado', key: 'estado' },
      { label: 'País', key: 'pais' },
      { label: 'Celular', key: 'celular' },
      { label: 'E-mail', key: 'email' },
      { label: 'Instagram', key: 'instagram' },
      { label: 'Facebook', key: 'facebook' },
      { label: 'LinkedIn', key: 'linkedin' },
      { label: 'Outros links', key: 'outros_links' },
      { label: 'Emergência — Nome', key: 'emergencia_nome' },
      { label: 'Emergência — Parentesco', key: 'emergencia_parentesco' },
      { label: 'Emergência — Telefone', key: 'emergencia_telefone' },
      { label: 'Emergência — E-mail', key: 'emergencia_email' },
      { label: 'Emergência — Cidade', key: 'emergencia_cidade' },
    ],
  },
  {
    key: 's6', title: 'Histórico pessoal',
    fields: [
      { label: 'Sobre você', key: 'sobre_voce', type: 'textarea' },
      { label: 'Processo de decisão', key: 'processo_decisao', type: 'textarea' },
      { label: 'Expectativas', key: 'expectativas', type: 'textarea' },
      { label: 'Motivações', key: 'motivacoes', type: 'textarea' },
      { label: 'Responsabilidades', key: 'responsabilidades', type: 'textarea' },
    ],
  },
  {
    key: 's7', title: 'Informações familiares',
    fields: [
      { label: 'Nome do pai', key: 'nome_pai' },
      { label: 'Nome da mãe', key: 'nome_mae' },
      { label: 'Pais cristãos?', key: 'pais_cristaos', options: [{ value: 'ambos', label: 'Ambos' }, { value: 'apenas_um', label: 'Apenas um' }, { value: 'nenhum', label: 'Nenhum' }] },
      { label: 'Família apoia?', key: 'familia_apoia', options: SIM_PARCIAL_NAO },
      { label: 'Situação familiar', key: 'situacao_familiar', type: 'textarea' },
      { label: 'Estado civil atual', key: 'estado_civil_atual', options: ESTADO_CIVIL },
      { label: 'Nome/idade do cônjuge', key: 'conjuge_nome_idade' },
      { label: 'Data do casamento', key: 'data_casamento', type: 'date_anos' },
      { label: 'Cônjuge apoia?', key: 'conjuge_apoia', options: SIM_NAO },
      { label: 'Cônjuge participará?', key: 'conjuge_participa', options: SIM_NAO },
      { label: 'Tempo comprometido(a)', key: 'tempo_compromisso' },
      { label: 'Parceiro(a) apoia?', key: 'compromisso_apoia', options: SIM_NAO },
      { label: 'Situação relacional', key: 'situacao_relacional', type: 'textarea' },
      { label: 'Tem filhos?', key: 'tem_filhos', options: SIM_NAO },
      { label: 'Filhos', key: 'filhos_dados', type: 'children' },
      { label: 'Filhos virão?', key: 'filhos_virao', options: SIM_NAO },
      { label: 'Com quem os filhos ficarão', key: 'filhos_ficam_com' },
    ],
  },
  {
    key: 's8', title: 'Igreja e ministério',
    fields: [
      { label: 'Igreja', key: 'igreja_nome' },
      { label: 'Cidade da igreja', key: 'igreja_cidade' },
      { label: 'Tempo na igreja', key: 'tempo_igreja' },
      { label: 'Membro oficial?', key: 'membro_oficial', options: SIM_NAO },
      { label: 'Participa de ministério?', key: 'tem_ministerio', options: SIM_NAO },
      { label: 'Qual ministério', key: 'ministerio_qual' },
      { label: 'Tempo no ministério', key: 'ministerio_tempo' },
      { label: 'Tem liderança?', key: 'tem_lideranca', options: SIM_NAO },
      { label: 'Cargo de liderança', key: 'lideranca_cargo' },
      { label: 'Responsabilidades na igreja', key: 'responsabilidades_igreja', type: 'textarea' },
      { label: 'Conversou com o pastor?', key: 'conversou_pastor', options: SIM_NAO },
      { label: 'Pastor concorda?', key: 'pastor_concorda', options: SIM_PARCIAL_NAO },
      { label: 'Nome do pastor', key: 'pastor_nome' },
      { label: 'Cargo do pastor', key: 'pastor_cargo' },
      { label: 'E-mail do pastor', key: 'pastor_email' },
      { label: 'Telefone do pastor', key: 'pastor_telefone' },
      { label: 'Quem responde a recomendação', key: 'referencia_por', options: [{ value: 'pastor', label: 'O pastor' }, { value: 'lider', label: 'O líder da última escola ou projeto' }] },
    ],
  },
  {
    key: 's9', title: 'Referência de um Amigo',
    fields: [
      { label: 'Nome', key: 'ref_nome' },
      { label: 'Como se conheceram', key: 'ref_relacionamento' },
      { label: 'Tempo de amizade', key: 'ref_tempo' },
      { label: 'É cristã?', key: 'ref_crista', options: SIM_NAO },
      { label: 'E-mail', key: 'ref_email' },
      { label: 'Telefone', key: 'ref_telefone' },
    ],
  },
  {
    key: 's10', title: 'Histórico com organizações',
    fields: [
      { label: 'Participou de escola/projeto?', key: 'teve_historico', options: SIM_NAO },
      { label: 'Experiências anteriores', key: 'hist_lista', type: 'historico_lista' },
      { label: 'Qual escola/projeto', key: 'hist_qual' },
      { label: 'Organização/base', key: 'hist_org' },
      { label: 'Duração', key: 'hist_duracao' },
      { label: 'Quando', key: 'hist_quando' },
      { label: 'Líder responsável', key: 'hist_lider_nome' },
      { label: 'E-mail do líder', key: 'hist_lider_email' },
      { label: 'Telefone do líder', key: 'hist_lider_tel' },
    ],
  },
  {
    key: 's11', title: 'Espiritual e emocional',
    fields: [
      { label: 'Tempo convertido(a)', key: 'tempo_convertido' },
      { label: 'Experiência de conversão', key: 'conversao', type: 'textarea' },
      { label: 'Vida com Deus atualmente', key: 'vida_deus', type: 'textarea' },
      { label: 'Rotina devocional', key: 'devocional', type: 'textarea' },
      { label: 'Crescimento espiritual', key: 'crescimento_espiritual', type: 'textarea' },
      { label: 'Chamado missionário?', key: 'chamado', options: [{ value: 'sim', label: 'Sim' }, { value: 'em_discernimento', label: 'Em discernimento' }, { value: 'nao', label: 'Não' }] },
      { label: 'Descrição do chamado', key: 'chamado_descricao', type: 'textarea' },
      { label: 'Visão de missões', key: 'visao_missoes', type: 'textarea' },
      { label: 'Acompanhamento psicológico?', key: 'psicologico', options: [{ value: 'sim_faz', label: 'Sim, faz' }, { value: 'sim_fez', label: 'Sim, já fez' }, { value: 'nao', label: 'Não' }] },
      { label: 'Diagnóstico/situação emocional', key: 'diagnostico_emocional', type: 'textarea' },
      { label: 'Aberto a acomp. pastoral?', key: 'acompanhamento_pastoral', options: SIM_NAO },
      { label: 'Casa de recuperação?', key: 'recuperacao', options: SIM_NAO },
      { label: 'Detalhes da recuperação', key: 'recuperacao_detalhes' },
      { label: 'Condição atual (recuperação)', key: 'recuperacao_hoje', type: 'textarea' },
    ],
  },
  {
    key: 's12', title: 'Saúde física',
    fields: [
      { label: 'Problemas de saúde', key: 'saude_geral', type: 'textarea' },
      { label: 'Alergias', key: 'alergias' },
      { label: 'Restrição alimentar', key: 'restricao_alimentar' },
      { label: 'Limitação física', key: 'limitacao_fisica' },
      { label: 'Cirurgias', key: 'cirurgias' },
      { label: 'Usa medicamento contínuo?', key: 'usa_medicamento', options: SIM_NAO },
      { label: 'Medicamento', key: 'med_nome' },
      { label: 'Motivo/diagnóstico', key: 'med_motivo' },
      { label: 'Dosagem', key: 'med_dosagem' },
      { label: 'Possui receita?', key: 'med_receita', options: SIM_NAO },
      { label: 'Plano de saúde?', key: 'plano_saude', options: SIM_NAO },
      { label: 'Qual plano', key: 'plano_saude_qual' },
      { label: 'Orientações de emergência médica', key: 'emergencia_medica', type: 'textarea' },
    ],
  },
  {
    key: 's13', title: 'Questões legais',
    fields: [
      { label: 'Antecedente criminal?', key: 'antecedente', options: SIM_NAO },
      { label: 'Descrição do antecedente', key: 'antecedente_descricao', type: 'textarea' },
      { label: 'Pendência jurídica?', key: 'pendencia_juridica', options: SIM_NAO },
      { label: 'Restrição legal?', key: 'restricao_legal', options: SIM_NAO },
    ],
  },
  {
    key: 's14', title: 'Financeiro',
    fields: [
      { label: 'Tipo de apoio', key: 'apoio_tipo', options: [{ value: 'proprio', label: 'Próprio' }, { value: 'familia', label: 'Família' }, { value: 'igreja', label: 'Igreja' }, { value: 'mantenedores', label: 'Mantenedores' }, { value: 'misto', label: 'Misto' }] },
      { label: 'Igreja ajudará?', key: 'ajuda_igreja', options: [{ value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }, { value: 'em_conversa', label: 'Em conversa' }] },
      { label: 'Consegue pagar tudo?', key: 'pagar_tudo', options: SIM_PARCIAL_NAO },
      { label: 'Levantará mantenedores?', key: 'mantenedores', options: [{ value: 'sim_ja_iniciou', label: 'Sim, já iniciou' }, { value: 'sim_nao_iniciou', label: 'Sim, ainda não iniciou' }, { value: 'nao', label: 'Não' }] },
      { label: 'Situação financeira', key: 'situacao_financeira', type: 'textarea' },
      { label: 'Possui dívidas?', key: 'dividas', options: SIM_NAO },
    ],
  },
]

// Nomes das seções e dos campos obrigatórios que não aparecem acima, para
// dizer o que falta num rascunho.
export const FORM_SECTION_TITLE: Record<string, string> = {
  s3: 'Termo de compromisso', s11: 'Espiritual e emocional', s15: 'Documentos', s16: 'Aceite final',
  ...Object.fromEntries(SECTIONS.map(s => [s.key, s.title])),
}

export const FORM_FIELD_LABEL: Record<string, string> = {
  aceite_termos: 'Termos', documento: 'RG, CPF, CNH ou passaporte',
  decl_verdadeiro: 'Declarações', decl_compromisso: 'Declarações', decl_referencias: 'Declarações',
  doc_foto: 'Foto', doc_passaporte: 'Passaporte (arquivo)', doc_identificacao: 'RG (frente e verso), CNH ou outro documento',
  maior_18: 'Aceites finais', final_verdadeiro: 'Aceites finais', final_ciente_avaliacao: 'Aceites finais',
  final_sem_garantia: 'Aceites finais', final_autorizo_contato: 'Aceites finais', final_documentos_adicionais: 'Aceites finais',
  aceite_historico_instituicoes: 'Aceites finais', aceite_orientacoes: 'Aceites finais',
  ...Object.fromEntries(SECTIONS.flatMap(s => s.fields.map(f => [f.key, f.label]))),
  pastor_email: 'E-mail ou telefone do pastor',
}
