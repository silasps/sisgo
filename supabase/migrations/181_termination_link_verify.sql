-- Link do formulário de desligamento é pessoal: antes de ver o formulário a
-- pessoa confirma quem é (CPF ou data de nascimento da ficha). Erros contam
-- aqui; depois de 5 o link trava até o DH gerar outro (form_token novo).
alter table staff_termination_requests
  add column form_verify_attempts int not null default 0;
