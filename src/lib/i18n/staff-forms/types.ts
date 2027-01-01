export type StaffLang = 'pt' | 'en' | 'es'

export interface StaffFormDict {
  lang: StaffLang

  // ── Navigation / chrome ────────────────────────────────────────────────
  nav: {
    section_of: string        // "Seção {n} de {total}"
    back: string
    next: string
    submit: string
    saving: string
    error_save: string
    error_required_field: string
    section_incomplete: string
    select_placeholder: string
    loading_cep: string
    choose_file: string
    no_file_chosen: string
    change_file: string
    remove_file: string
    doc_required: string
    doc_optional: string
    doc_conditional: string
    doc_ready: string
    doc_attached: string
    doc_drop_generic: string
    doc_drop_hint: string
    photo_model_caption: string
    crop_title: string
    crop_zoom_label: string
    crop_confirm_label: string
    crop_cancel_label: string
    crop_error_label: string
    crop_edit_label: string
    exit: string
    exit_confirm_title: string
    exit_confirm_message: string
    exit_confirm_confirm: string
    exit_confirm_cancel: string
  }

  // ── Lang switcher ──────────────────────────────────────────────────────
  langSwitcher: { label: string }

  // ── Common options ─────────────────────────────────────────────────────
  opts: {
    yes: string
    no: string
    partially: string
    other: string
    gender_m: string
    gender_f: string
    native: string
    basic: string
    intermediate: string
    advanced: string
    fluent: string
    dont_speak: string
  }

  // ── Submitted screen ───────────────────────────────────────────────────
  submitted: {
    title: string
    body: string              // {org} placeholder
    title_update: string
    body_update: string
    back_to_home: string
    next_title: string
    next_body: string
    next_body_friend: string
    gen_pastor: string
    new_pastor: string
    gen_friend: string
    new_friend: string
    copy: string
    copied: string
    generating: string
    link_hint: string
  }

  // ── S1: E-mail ─────────────────────────────────────────────────────────
  s1: {
    section: string
    title: string
    email: string
    email_hint: string
    celular: string
  }

  // ── S2: Dados Pessoais ─────────────────────────────────────────────────
  s2: {
    section: string
    title: string
    nome: string
    sexo: string
    data_nascimento: string
    estado_civil: string
    is_brasileiro: string
    is_brasileiro_sim: string
    is_brasileiro_nao: string
    nacionalidade: string
    fluencia_portugues: string
    idioma_preferencia: string
    // Education & skills
    formacao_section: string
    escolaridade: string
    fundamental: string
    medio: string
    tecnico: string
    superior_incompleto: string
    superior: string
    pos_graduacao: string
    mestrado: string
    doutorado: string
    profissao: string
    habilidades: string
    habilidades_ph: string
    especializacao_profissional: string
    especializacao_profissional_ph: string
    escolas_instituicao: string
    escolas_instituicao_ph: string
    escolas_instituicao_mes_ano: string
    escolas_instituicao_local: string
    escolas_instituicao_local_ph: string
    escolas_instituicao_pais: string
    escolas_instituicao_pais_ph: string
    escolas_instituicao_add: string
    escolas_instituicao_remove: string
    escolas_instituicao_hint: string
    escolas_instituicao_split_ask: string
    escolas_instituicao_split: string
    escolas_instituicao_split_done: string
    // Languages
    idiomas_section: string
    idioma_nativo: string
    idioma_nativo_ph: string
    idioma_outro_label: string
    idioma_fluencia: string
    idioma_add: string
    idioma_portugues: string
    idioma_ingles: string
    idioma_espanhol: string
    outro_idioma: string
    outro_idioma_ph: string
    // Documents
    documentos_section: string
    rg: string
    cpf: string
    nome_mae: string
    nome_mae_hint: string
    nome_mae_nao_consta: string
    passaporte_opcional: string
    passaporte_obrigatorio: string
    paises_residencia: string
    paises_residencia_hint: string
    paises_residencia_ph: string
    paises_residencia_add: string
    paises_residencia_remove: string
    // Address
    endereco_section: string
    cep: string
    endereco_rua: string
    bairro: string
    cidade: string
    estado: string
    pais: string
    zip_ph: string
    celular: string
    email_contato: string
    // Social media
    redes_section: string
    instagram: string
    facebook: string
    tiktok: string
    linkedin: string
    // Emergency contact
    emergencia_section: string
    emergencia_hint: string
    emergencia_nome: string
    emergencia_parentesco: string
    emergencia_telefone: string
    emergencia_email: string
  }

  // ── S3: Família ────────────────────────────────────────────────────────
  s3: {
    section: string
    title: string
    civil_label: string
    civil_from_s2: string
    // Marital options
    solteiro: string
    casado: string
    divorciado: string
    viuvo: string
    // Spouse
    conjuge_section: string
    conjuge_nome: string
    conjuge_data_nascimento: string
    data_casamento: string
    data_casamento_anos: string
    conjuge_vira: string
    certidao_casamento: string
    certidao_casamento_notice: string
    certidao_casamento_skip_label: string
    certidao_casamento_skip_reason: string
    certidao_casamento_skip_reason_ph: string
    // Children
    tem_filhos: string
    filhos_dados: string
    filhos_contagem: string
    filhos_nome_ph: string
    filhos_sexo: string
    filhos_nascimento: string
    filhos_idade_anos: string     // "{anos} ano(s)"
    filhos_idade_meses: string    // "{meses} mês(es)"
    filhos_idade_anos_meses: string // "{anos} ano(s) e {meses} mês(es)"
    filhos_add: string
    filhos_remove: string
    filhos_virao: string
    filhos_moram_com_voce: string
  }

  // ── S4: Igreja e Vida Espiritual ───────────────────────────────────────
  s4: {
    section: string
    title: string
    igreja_nome: string
    igreja_cidade: string
    tempo_igreja: string
    membro: string
    tem_ministerio: string
    ministerio_qual: string
    tem_lideranca: string
    lideranca_qual: string
    pastor_section: string
    pastor_nome: string
    pastor_cargo: string
    pastor_email: string
    pastor_telefone: string
    conversou_pastor: string
    pastor_concorda: string
    igreja_ciente: string
    pastor_hint: string
    referencia_section: string
    referencia_por: string
    referencia_pastor: string
    referencia_lider: string
    referencia_lider_hint: string
    amigo_section: string
    amigo_nome: string
    amigo_email: string
    amigo_telefone: string
    amigo_hint: string
    amigo_missing_error: string
  }

  // ── S5: Experiência Recente ────────────────────────────────────────────
  s5: {
    section: string
    title: string
    tipo_label: string
    tipo_escola: string
    tipo_missao: string
    tipo_nenhuma: string
    tipo_ja_sirvo: string
    referencia_lider_escola: string
    referencia_lider_missao: string
    referencia_lider_hint: string
    referencia_pode_mudar: string
    referencia_sem_lider: string
    escola_nome: string
    escola_periodo: string
    escola_lideranca_section: string
    escola_lider_nome: string
    escola_lider_email: string
    escola_lider_tel: string
    missao_descricao: string
    missao_organizacao: string
    missao_duracao: string
    missao_lideranca_section: string
    missao_lider_nome: string
    missao_lider_email: string
    missao_lider_tel: string
    conexao_section: string
    conhece_parente: string
    vinculo_tipo: string
    parentesco: string
    conhecido: string
    vinculo_nome: string
    vinculo_descricao: string
  }

  // ── S6: Servir nesta instituição ────────────────────────────────────────
  s6: {
    section: string
    title: string
    como_servir: string
    como_servir_update: string
    integral: string
    parcial: string
    temporario: string
    quanto_tempo: string
    quanto_tempo_update: string
    quanto_tempo_ph: string
    qual_ministerio: string
    qual_ministerio_update: string
    ministerio_placeholder: string
    ministerio_search_placeholder: string
    ministerio_modal_title: string
    ministerio_empty: string
    data_chegada: string
    data_inicio: string
    data_fim: string
    motivacao: string
    motivacao_update: string
    motivacao_update_ph: string
    projeto_hint_update: string
    motivacao_ph: string
    projeto: string
    projeto_ph: string
    sem_projeto_label: string
    hospedagem_base: string
    hospedagem_sim: string
    hospedagem_nao: string
    hospedagem_nao_sei: string
    hospedagem_onde: string
    hospedagem_onde_ph: string
  }

  // ── S7: Saúde ──────────────────────────────────────────────────────────
  s7: {
    section: string
    title: string
    problema_saude: string
    problema_saude_desc: string
    problema_saude_doc: string
    limitacao_fisica: string
    limitacao_fisica_desc: string
    limitacao_fisica_doc: string
    medicamento_controlado: string
    medicamento_controlado_desc: string
    medicamento_controlado_doc: string
    alergia: string
    alergia_desc: string
    alergia_doc: string
    doc_hint: string
  }

  // ── S8: Questões Jurídicas ─────────────────────────────────────────────
  s8: {
    section: string
    title: string
    pendencia_judicial: string
    pendencia_judicial_desc: string
    decl_verdadeiro: string
    decl_respeito: string
    decl_sem_condenacao_menor: string
  }

  // ── S9: Finanças ───────────────────────────────────────────────────────
  s9: {
    section: string
    title: string
    apoio_financeiro: string
    apoio_qual: string
    apoio_qual_ph: string
    situacao_financeira: string
    situacao_financeira_ph: string
    situacao_financeira_ph_update: string
    tem_dividas: string
  }

  // ── S10: Documentos e Aceite Final ─────────────────────────────────────
  s10: {
    section: string
    title: string
    docs_intro: string
    foto_instrucoes_label: string
    foto_instrucoes: string
    foto_drop_label: string
    doc_foto: string
    doc_rg_frente: string
    doc_rg_verso: string
    doc_passaporte: string
    doc_id_outro: string
    doc_id_outro_hint: string
    doc_antecedentes_exterior: string
    doc_antecedentes_exterior_hint: string
    doc_antecedentes_pf: string
    doc_antecedentes_pf_intro: string
    doc_antecedentes_pf_link: string
    doc_antecedentes_pf_passos_titulo: string
    doc_antecedentes_pf_passo1: string
    doc_antecedentes_pf_passo2: string
    doc_antecedentes_pf_passo3: string
    doc_antecedentes_pf_passo4: string
    doc_antecedentes_pf_problema: string
    doc_antecedentes_pf_ajuda_label: string
    doc_antecedentes_pf_ajuda_motivo: string
    doc_antecedentes_pf_ajuda_motivo_ph: string
    doc_antecedentes_pf_required_error: string
    doc_compressing: string
    doc_tipo_rg: string
    doc_tipo_cnh: string
    doc_cnh: string
    doc_outro_extra: string
    doc_id_required_error: string
    doc_hint_generic: string
    lgpd_heading: string
    lgpd_text: string
    lgpd_checkbox: string
    historico_consent: string
    maior_18: string
    decl_ciencia_verificacao: string
    menor_aviso_titulo: string
    menor_aviso_texto: string
    responsavel_nome: string
    responsavel_email: string
    responsavel_telefone: string
    doc_autorizacao_responsavel: string
    doc_autorizacao_responsavel_hint: string
  }

  // ── Chrome da landing de "servir" (servir/page.tsx e variantes) ────────
  servirChrome: {
    hero_badge: string
    hero_title: string
    hero_subtitle: string
    cta_serve_here: string
    about_eyebrow: string
    opportunities_title: string
    learn_more: string
    no_ministry_hint: string
    registration_eyebrow: string
    registration_title: string
    registration_subtitle: string
    footer_tagline: string
    footer_other_opportunities: string
    footer_rights: string
  }

  // ── Chrome das páginas curtas de pré-inscrição (standalone/embed) ──────
  standaloneChrome: {
    badge: string
    learn_more: string
    powered_by: string
  }

  // ── Chrome do formulário grande pós-aceite (formulario-obreiro/[token]) ─
  bigFormChrome: {
    title: string
    link_expired_title: string
    link_expired_body: string
    already_sent_title: string
    already_sent_body: string
    welcome_title: string
    welcome_body_print: string
    welcome_body_online: string
    welcome_title_update: string
    welcome_body_update: string
    privacy_notice: string
    footer_contact: string
  }

  // ── Readmissão: já foi obreiro aqui e volta pela ligação de novo ───────
  readmission: {
    welcome_title: string
    welcome_body: string
    address_title: string
    address_body: string
    address_confirm: string
    docs_title: string
    docs_body: string
    docs_confirm: string
    review_required_error: string
  }
}
