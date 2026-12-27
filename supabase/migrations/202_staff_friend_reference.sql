-- A instituição define se a candidatura de obreiro pede recomendação de um
-- amigo. Ligado (padrão): o formulário exige nome e e-mail do amigo, o pedido
-- sai por e-mail como o do pastor e a etapa entra no andamento. Desligado: não
-- pergunta, não cria etapa nem pendência.
alter table public.organizations
  add column if not exists staff_friend_reference_required boolean not null default true;
