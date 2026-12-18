-- Entrevista de saída avulsa (/[slug]/entrevista-saida/[token]) também é
-- pessoal: antes das perguntas a pessoa confirma CPF ou data de nascimento
-- da ficha (mesma regra do formulário de desligamento, migration 181).
-- Erros contam aqui; com 5 o link trava até o DH gerar outro (token novo).
alter table staff_exit_interviews
  add column verify_attempts int not null default 0;
