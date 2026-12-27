-- Evento é área própria (menu Eventos), não uma escola. Por baixo ele
-- continua sendo um registro de `schools` com school_type = 'evento' (as
-- edições são `school_classes`), mas pode:
--   * ser organizado por um ministério (event_ministry_id), ou pela base (nulo);
--   * estar ligado a uma escola (event_school_id) e, opcionalmente, a uma
--     turma dela (event_class_id) — ou a nada.
-- Quem lidera o ministério organizador ou a escola ligada gerencia o evento
-- (lib/auth/unit-access.ts). Colunas novas em vez de reaproveitar
-- linked_ministry_id, que quer dizer "escola e ministério são o mesmo time"
-- e alimenta o processo de inscrição de obreiro.

alter table public.schools
  add column if not exists event_ministry_id uuid references public.ministries(id) on delete set null,
  add column if not exists event_school_id uuid references public.schools(id) on delete set null,
  add column if not exists event_class_id uuid references public.school_classes(id) on delete set null;

create index if not exists schools_event_ministry_idx on public.schools (event_ministry_id) where event_ministry_id is not null;
create index if not exists schools_event_school_idx on public.schools (event_school_id) where event_school_id is not null;

comment on column public.schools.event_ministry_id is 'Evento: ministério que organiza (nulo = a base).';
comment on column public.schools.event_school_id is 'Evento: escola a que está ligado (opcional).';
comment on column public.schools.event_class_id is 'Evento: turma da escola ligada (opcional; exige event_school_id).';
