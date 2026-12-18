-- Desligamento por link: o DH (ou o líder) gera um link e a pessoa preenche
-- o formulário de desligamento sem login; logo em seguida, na mesma tela,
-- responde a entrevista de saída. O pedido vai direto pro DH concluir.
-- Regras e telas: src/lib/staff/termination.ts, terminationActions.ts e
-- src/app/[slug]/desligamento/[token].

-- Origem 'dh': o DH iniciou o processo (antes só obreiro ou líder).
alter table staff_termination_requests
  drop constraint if exists staff_termination_requests_origin_check;
alter table staff_termination_requests
  add constraint staff_termination_requests_origin_check check (origin in ('obreiro', 'lider', 'dh'));

-- Token do link público do formulário (vale enquanto o pedido espera o formulário).
alter table staff_termination_requests
  add column form_token text unique;

update staff_termination_requests
  set form_token = encode(gen_random_bytes(18), 'hex')
  where status = 'aguardando_formulario' and form_token is null;

-- A entrevista de saída passa a poder nascer junto com o formulário (antes
-- do DH concluir): fica ligada ao pedido e ganha o termination_id na conclusão.
alter table staff_exit_interviews
  alter column termination_id drop not null,
  add column request_id uuid references staff_termination_requests(id) on delete set null,
  add constraint staff_exit_interviews_link_check check (termination_id is not null or request_id is not null);

create index idx_staff_exit_interviews_request on staff_exit_interviews(request_id);
