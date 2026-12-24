-- Medição de uso do sistema, sem dados pessoais (estudo de clareza, 2026-12).
--
-- 1. screen_view_counts: quantas vezes cada tela foi aberta por dia, por
--    grupo de papel. Não guarda quem abriu, nem hora, nem IP.
-- 2. usability_survey_answers + usability_survey_status: questionário SUS
--    trimestral dos líderes. As respostas não têm user_id; o status só diz
--    se a pessoa já respondeu (ou adiou) naquele trimestre, para não
--    perguntar de novo — as duas tabelas não se ligam.
-- 3. tree_test_results + tree_test_participants: teste de navegação (tree
--    testing) do menu. Os resultados levam só uma sessão aleatória; o
--    participante fica registrado à parte, para não repetir o teste.
--
-- Tudo é lido/escrito pelo servidor com a service role (RLS ligado, sem
-- policies: ninguém acessa direto pelo cliente).

create table if not exists public.screen_view_counts (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  day date not null default current_date,
  route text not null,
  role_group text not null,
  views integer not null default 0,
  primary key (organization_id, day, route, role_group)
);
alter table public.screen_view_counts enable row level security;

create or replace function public.bump_screen_view(p_org uuid, p_route text, p_group text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.screen_view_counts (organization_id, day, route, role_group, views)
  values (p_org, (now() at time zone 'America/Sao_Paulo')::date, left(p_route, 200), p_group, 1)
  on conflict (organization_id, day, route, role_group)
  do update set views = public.screen_view_counts.views + 1;
$$;
revoke all on function public.bump_screen_view(uuid, text, text) from public, anon, authenticated;

create table if not exists public.usability_survey_answers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  period text not null,
  role_group text not null,
  answers smallint[] not null check (array_length(answers, 1) = 10),
  score numeric(5,1) not null check (score between 0 and 100),
  comment text,
  answered_on date not null default current_date
);
create index if not exists usability_survey_answers_org_period on public.usability_survey_answers (organization_id, period);
alter table public.usability_survey_answers enable row level security;

create table if not exists public.usability_survey_status (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  period text not null,
  answered boolean not null default false,
  snoozed_until date,
  primary key (organization_id, user_id, period)
);
alter table public.usability_survey_status enable row level security;

create table if not exists public.tree_test_participants (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  study text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  tree text not null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (organization_id, study, user_id)
);
alter table public.tree_test_participants enable row level security;

create table if not exists public.tree_test_results (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  study text not null,
  tree text not null,
  session uuid not null,
  role_group text not null,
  task_id text not null,
  chosen_node text,
  success boolean not null,
  direct boolean not null,
  seconds integer not null,
  created_on date not null default current_date
);
create index if not exists tree_test_results_org_study on public.tree_test_results (organization_id, study);
alter table public.tree_test_results enable row level security;
