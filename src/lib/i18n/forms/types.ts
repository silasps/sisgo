export type Lang = 'pt' | 'en' | 'es'

export interface FormDict {
  lang: Lang

  // ── Navigation / chrome ────────────────────────────────────────────────
  nav: {
    section_of: string        // "Seção {n} de {total}" — {n} and {total} replaced in component
    back: string              // "← Anterior"
    next: string              // "Próximo →"
    submit: string            // "Enviar formulário ✓"
    saving: string            // "Salvando…"
    error_save: string
    error_required_field: string
    section_incomplete: string
    select_placeholder: string // "Selecione…"
    loading_cep: string
    choose_file: string
    no_file_chosen: string
    searching_cep: string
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
    not_applicable: string
    gender_m: string
    gender_f: string
    native: string
    basic: string
    intermediate: string
    advanced: string
    fluent: string
    dont_speak: string
    currently_studying: string
    studied_before: string
    scale_ruim: string
    scale_regular: string
    scale_bom: string
    scale_excelente: string
  }

  // ── Submitted screen ───────────────────────────────────────────────────
  submitted: {
    title: string
    body: string      // use {school} as placeholder
    next_title: string
    next_body: string
    gen_pastor: string
    new_pastor: string
    next_body_leader: string
    gen_leader: string
    new_leader: string
    gen_friend: string
    new_friend: string
    copy: string
    copied: string
    generating: string
    link_hint: string
    payment_title: string
    payment_gate_hint: string
    receipt_label: string
    receipt_hint: string
    receipt_send: string
    receipt_sending: string
    receipt_success: string
    event_info_title: string
    event_info_pdf: string
    price_title: string
    price_daily: string
    price_stay: string       // {arrival}, {departure}, {n}
    price_people: string
    price_people_couple: string
    price_total: string
    price_capped: string     // {cap}
    price_missing_dates: string
    pix_title: string
    pix_key_type: string
    pix_key: string
    pix_beneficiary: string
    pix_copy: string
    pix_copied: string
    payer_name: string
    confirmation_notice: string
    receipt_check_running: string
    receipt_check_ok: string
    receipt_check_ok_amount: string
    receipt_check_doubt: string
    receipt_check_not_receipt: string
    receipt_check_unreadable: string
    receipt_check_confirm: string
    receipt_send_anyway: string
  }

  // ── Section 1 ──────────────────────────────────────────────────────────
  s1: {
    section: string
    title: string
    nome: string
  }

  // ── Section 3 ──────────────────────────────────────────────────────────
  s3: {
    section: string
    title: string
    local_escola: string
    local_base: string
    terms: string[]   // exactly 10 items
    termo4_evento: string  // termo 4 reescrito p/ evento (sem citar "missão")
    termo5_evento: string  // termo 5 reescrito p/ evento (sem citar "missão")
    aceite: string
  }

  // ── Section 4 ──────────────────────────────────────────────────────────
  s4: {
    section: string
    title: string
    title_evento: string
    escola: string
    escola_evento: string
    turma: string
    como_conheceu: string
    como_conheceu_evento: string
    como_conheceu_jocum: string
    conversou_equipe: string
    conversou_com_quem: string
    motivacao: string
    how_know_indicacao: string
    how_know_redes: string
    how_know_site: string
    how_know_evento: string
    how_know_church: string
    how_know_outro: string
    conversou_sim: string
    conversou_nao: string
    data_chegada: string
    data_chegada_hint: string
    horario_chegada: string
    data_saida: string
    horario_saida: string
    base_origem: string
    meio_transporte: string
    necessidades_acomodacao: string
    categoria_hospedagem: string
    cat_masculina: string
    cat_feminina: string
    cat_casal: string
    cat_esgotada: string
    cat_all_full: string
    cat_hint: string
    cat_required_error: string
    cat_casal_error: string
    cat_sexo_error: string   // {categoria}
    saida_antes_chegada: string
  }

  // ── Section 5 ──────────────────────────────────────────────────────────
  s5: {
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
    idioma_preferencia_outro: string
    // Marital options
    solteiro: string; casado: string; comprometido: string; divorciado: string; viuvo: string
    conjuge_nome: string
    conjuge_participa_evento: string
    conjuge_participa_sim: string
    conjuge_participa_nao: string
    conjuge_participa_hint: string
    conjuge_data_nascimento: string
    conjuge_email: string
    conjuge_celular: string
    // Sub-sections
    formacao_section: string
    formacao: string
    estudando: string
    curso_atual: string
    profissao: string
    trabalha: string
    experiencias: string
    habilidades: string
    idiomas_section: string
    idioma_portugues: string
    idioma_ingles: string
    idioma_espanhol: string
    outro_idioma: string
    outro_idioma_placeholder: string
    documentos_section: string
    documentos_hint: string
    rg: string
    cnh: string
    cpf: string
    passaporte_opcional: string
    passaporte_required: string
    servico_militar: string
    sm_sim: string; sm_nao: string; sm_na: string
    // Address
    endereco_section: string
    cep: string
    bairro: string
    endereco_rua: string
    cidade: string
    estado: string
    pais: string
    zip_placeholder: string
    celular: string
    email: string
    // Social
    redes_section: string
    outros_links: string
    // Emergency
    emergencia_section: string
    emergencia_hint: string
    emergencia_nome: string
    emergencia_parentesco: string
    emergencia_telefone: string
    emergencia_email: string
    emergencia_cidade: string
    // Civil status display
    civil_label: string    // "Estado civil:"
    civil_from_s5: string  // "(conforme informado na seção 5)"
  }

  // ── Section 6 ──────────────────────────────────────────────────────────
  s6: {
    section: string
    title: string
    sobre_voce: string
    processo_decisao: string
    expectativas: string
    motivacoes: string
    responsabilidades: string
  }

  // ── Section 7 ──────────────────────────────────────────────────────────
  s7: {
    section: string
    title: string
    nome_pai: string
    nome_mae: string
    pais_cristaos: string
    pc_ambos: string; pc_apenas_um: string; pc_nenhum: string
    familia_apoia: string
    situacao_familiar: string
    // Married
    conjuge_nome_idade: string
    data_casamento: string
    data_casamento_anos: string
    conjuge_apoia: string
    conjuge_participa: string
    // Engaged
    tempo_compromisso: string
    compromisso_apoia: string
    situacao_relacional: string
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
    filhos_ficam_com: string
  }

  // ── Section 8 ──────────────────────────────────────────────────────────
  s8: {
    section: string
    title: string
    igreja_nome: string
    igreja_cidade: string
    tempo_igreja: string
    membro_oficial: string
    tem_ministerio: string
    ministerio_qual: string
    ministerio_tempo: string
    tem_lideranca: string
    lideranca_cargo: string
    responsabilidades_igreja: string
    pastor_section: string
    conversou_pastor: string
    pastor_concorda: string
    pastor_nome: string
    pastor_cargo: string
    pastor_email: string
    pastor_telefone: string
    pastor_hint: string
    pastor_infobox: string
    referencia_por: string
    referencia_pastor: string
    referencia_lider: string
    referencia_lider_hint: string
    pastor_pc_sim: string; pastor_pc_parcialmente: string; pastor_pc_nao: string
  }

  // ── Section 9 ──────────────────────────────────────────────────────────
  s9: {
    section: string
    title: string
    infobox: string
    ref_nome: string
    ref_relacionamento: string
    ref_tempo: string
    ref_crista: string
    ref_email: string
    ref_telefone: string
  }

  // ── Section 10 ─────────────────────────────────────────────────────────
  s10: {
    section: string
    title: string
    teve_historico: string
    hist_qual: string
    hist_org: string
    hist_duracao: string
    hist_quando: string
    hist_lider_nome: string
    hist_lider_email: string
    hist_lider_tel: string
    hist_contagem: string
    hist_add: string
    hist_remove: string
    infobox: string
    referencia_lider_hint: string
    referencia_pode_mudar: string
    referencia_sem_lider: string
    referencia_este_lider: string
  }

  // ── Section 11 ─────────────────────────────────────────────────────────
  s11: {
    section: string
    title: string
    autoaval_title: string
    autoaval_areas: string[]   // 15 areas
    autoaval_cols: string[]    // 4 columns: Ótimo, Bom, Regular, Melhorar
    vida_section: string
    tempo_convertido: string
    conversao: string
    vida_deus: string
    devocional: string
    crescimento_espiritual: string
    chamado_section: string
    chamado: string
    chamado_opts: [string, string, string]  // sim, em_discernimento, nao
    chamado_descricao: string
    visao_missoes: string
    emocional_section: string
    psicologico: string
    psico_sim_faz: string; psico_sim_fez: string; psico_nao: string
    diagnostico_emocional: string
    acompanhamento_pastoral: string
    recuperacao_section: string
    recuperacao: string
    recuperacao_detalhes: string
    recuperacao_hoje: string
  }

  // ── Section 12 ─────────────────────────────────────────────────────────
  s12: {
    section: string
    title: string
    saude_geral: string
    alergias: string
    restricao_alimentar: string
    limitacao_fisica: string
    cirurgias: string
    usa_medicamento: string
    med_nome: string
    med_motivo: string
    med_dosagem: string
    med_receita: string
    plano_saude: string
    plano_saude_qual: string
    emergencia_medica: string
  }

  // ── Section 13 ─────────────────────────────────────────────────────────
  s13: {
    section: string
    title: string
    antecedente: string
    antecedente_descricao: string
    pendencia_juridica: string
    restricao_legal: string
    decls: string[]   // 3 items
  }

  // ── Section 14 ─────────────────────────────────────────────────────────
  s14: {
    section: string
    title: string
    infobox: string
    apoio_tipo: string
    at_proprio: string; at_familia: string; at_igreja: string; at_mantenedores: string; at_misto: string
    ajuda_igreja: string
    ai_sim: string; ai_nao: string; ai_em_conversa: string
    pagar_tudo: string
    pt_sim: string; pt_parcialmente: string; pt_nao: string
    mantenedores: string
    mt_sim_ja: string; mt_sim_nao: string; mt_nao: string
    situacao_financeira: string
    dividas: string
  }

  // ── Section 15 ─────────────────────────────────────────────────────────
  s15: {
    section: string
    title: string
    infobox: string
    doc_foto: string
    doc_rg_frente_br: string
    doc_rg_verso_br: string
    doc_cnh: string
    doc_passaporte_br: string
    doc_passaporte_estrangeiro: string
    doc_outro: string
    add_outro_doc: string
    doc_id_required_error: string
  }

  // ── Section 16 ─────────────────────────────────────────────────────────
  s16: {
    section: string
    title: string
    maior_18: string
    finals: string[]   // 5 items
    orientacoes_title: string
    orientacoes_intro: string
    orientacoes_aceite: string
    historico_consent: string
  }

  // ── Reference form ─────────────────────────────────────────────────────
  ref: {
    // Page-level (server component strings)
    replaced_title: string
    replaced_body: string
    expired_title: string
    expired_body: string
    already_sent_title: string
    already_sent_body: string
    confidential: string
    footer: string
    // Form header
    form_type_pastor: string
    form_type_amigo: string
    form_type_lideranca_experiencia: string
    form_type_responsavel: string
    ref_for: string    // "Referência para" — name added by component
    org_label: string
    form_title_prefix: string   // "Formulário" — prefixa o tipo (ex.: "Formulário Pastoral")
    // Pastor form
    pastor_intro: string  // {name} placeholder
    pastor_nome: string
    pastor_cargo: string
    pastor_igreja: string
    pastor_cidade: string
    pastor_tempo_conhece: string
    pastor_email: string
    pastor_phone: string
    pastor_eval_title: string
    pastor_carater_q: string   // {name} placeholder
    pastor_responsabilidade: string  // {name} placeholder
    pastor_dificuldades: string
    pastor_dificuldades_detalhe: string
    pastor_autoridade: string  // {name} placeholder
    pastor_recomenda: string
    pastor_rec_sim: string; pastor_rec_ressalvas: string; pastor_rec_nao: string
    pastor_observacoes: string
    pastor_observacoes_ph: string
    pastor_apoia: string       // {name} placeholder
    pastor_apoia_sim: string; pastor_apoia_nao: string
    pastor_decl: string
    // Friend form
    amigo_intro: string        // {name} placeholder
    amigo_nome: string
    amigo_como_conheceu: string
    amigo_tempo: string
    amigo_crista: string
    amigo_email: string
    amigo_phone: string
    amigo_sobre_title: string
    amigo_carater_q: string    // {name} placeholder
    amigo_pontos_fortes: string
    amigo_crescimento: string
    amigo_pressao: string      // {name} placeholder
    amigo_relacionamentos: string
    amigo_recomenda: string
    amigo_observacoes: string
    amigo_observacoes_ph: string
    amigo_decl: string
    conduta_menores_q: string  // {name} placeholder
    conduta_menores_detalhe: string
    conduta_menores_nao: string
    conduta_menores_sim: string
    conduta_menores_aviso: string
    // Liderança de experiência recente form (escola/missão)
    lideranca_intro: string    // {name} placeholder
    lideranca_funcao: string
    lideranca_periodo: string
    lideranca_carater_q: string  // {name} placeholder
    lideranca_pontos_fortes: string
    lideranca_areas_atencao: string
    lideranca_recomenda: string
    lideranca_observacoes: string
    lideranca_observacoes_ph: string
    lideranca_decl: string
    // Autorização de responsável (candidato menor de idade)
    responsavel_intro: string  // {name} placeholder
    responsavel_nome_confirma: string
    responsavel_parentesco: string
    responsavel_parentesco_mae: string
    responsavel_parentesco_pai: string
    responsavel_parentesco_tutor: string
    responsavel_parentesco_outro: string
    responsavel_observacoes: string
    responsavel_observacoes_ph: string
    responsavel_decl: string  // {name} placeholder
    // Common
    submit: string
    submitting: string
    success_title: string
    success_body: string  // {school} placeholder
  }

  // ── Registration (pre-inscription) form ────────────────────────────────
  registration: {
    full_name: string
    full_name_ph: string
    email: string
    email_ph: string
    language: string
    language_ph: string
    communication_language: string
    communication_language_ph: string
    phone: string
    phone_optional: string
    class_interest: string
    class_no_pref: string
    message: string
    message_optional: string
    message_ph: string
    submit: string
    submitting: string
    success_title: string
    success_body: string
    contact_consent: string
    error_fallback: string
  }

  // ── Chrome da landing da escola (escola/[schoolSlug]/page.tsx) ─────────
  landingChrome: {
    nav_about: string
    nav_programs: string
    nav_next_class: string
    nav_cta: string
    hero_cta_primary: string
    hero_cta_secondary: string
    about_eyebrow: string
    about_fallback_description: string
    about_target_audience_label: string
    stat_duration_label: string
    stat_theory_label: string
    stat_theory_value: string
    stat_field_label: string
    stat_field_value: string
    stat_type_label: string
    structure_eyebrow: string
    structure_title: string
    phase1_title: string
    phase1_weeks: string
    phase1_description: string
    phase2_title: string
    phase2_weeks: string
    phase2_description: string
    programs_eyebrow: string
    programs_title: string
    programs_subtitle: string
    prerequisites_eyebrow: string
    prerequisites_title: string
    next_class_eyebrow: string
    info_starts: string
    info_ends: string
    info_location: string
    info_investment: string
    registrations_open_cta: string
    registrations_soon: string
    registrations_soon_hint: string
    registrations_closed: string
    registrations_closed_hint: string
    registration_eyebrow: string
    registration_title: string
    registration_subtitle: string
    registration_direct_eyebrow: string
    registration_direct_title: string
    registration_direct_subtitle: string
    footer_tagline: string
    footer_home: string
    footer_other_schools: string
    footer_rights: string
  }

  // ── Chrome das páginas curtas de pré-inscrição (standalone/embed) ──────
  standaloneChrome: {
    badge: string
    learn_more: string
    powered_by: string
  }

  // ── Chrome do formulário grande pós-aceite (formulario/[token]) ────────
  bigFormChrome: {
    org_label: string
    fallback_title: string
    link_expired_title: string
    link_expired_body: string
    link_expired_body_evento: string
    already_sent_title: string
    already_sent_body: string
    welcome_title: string
    welcome_body_print: string
    welcome_body_online: string
    welcome_title_update: string
    welcome_body_update: string
    privacy_notice: string
    footer_contact: string
    footer_contact_evento: string
  }
}
