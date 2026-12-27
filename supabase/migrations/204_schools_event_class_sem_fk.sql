-- schools.event_class_id (migration 199) era uma segunda chave estrangeira
-- entre schools e school_classes. Com duas, a API do Supabase não sabe qual
-- usar e recusa toda consulta que busca turma e escola juntas
-- ("more than one relationship was found"): Início, Inscrições, Calendário,
-- Pessoas… Sai só a chave; a coluna fica, e um gatilho faz o que ela fazia
-- (limpar a ligação quando a turma é excluída).
--
-- Regra: não criar outra FK entre schools e school_classes.
alter table public.schools drop constraint if exists schools_event_class_id_fkey;

create or replace function public.clear_event_class_link() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update schools set event_class_id = null where event_class_id = old.id;
  return old;
end $$;

drop trigger if exists clear_event_class_link on public.school_classes;
create trigger clear_event_class_link after delete on public.school_classes
  for each row execute function public.clear_event_class_link();

comment on column public.schools.event_class_id is
  'Evento: turma da escola ligada (opcional; exige event_school_id). Sem FK de propósito: ver migration 204.';
