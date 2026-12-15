-- ============================================================
-- SISGO — Migration 179: balanço de fim de ano
-- ============================================================
--
-- Todo fim de ano a base pede aos líderes os números da unidade (alunos,
-- locais de prático, impactos, projeto social, novidades) para montar o
-- balanço do ano. Decisões do usuário (2026-12-15):
--   • cada líder (escola/ministério) preenche o da sua unidade, já com o
--     que o sistema sabe;
--   • registros durante o ano (unit_activities, com data → filtro por
--     qualquer período) + um fechamento anual (annual_reports) que a base
--     abre com prazo, com aviso e cobrança aos líderes;
--   • seções fixas que o sistema soma + perguntas extras da base;
--   • página com totais/filtros/PDF, onde a base também cria seções e dados
--     novos (annual_report_sections/items).

-- Nº de alunos informado pelo líder quando nem todos estão no sistema
-- (turmas antigas). Na conta: reported_student_count ?? matrículas.
alter table school_classes
  add column if not exists reported_student_count integer check (reported_student_count >= 0);

-- ── Registros durante o ano ─────────────────────────────────────────────
create table unit_activities (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  -- Unidade dona do registro; os dois nulos = registro da base.
  school_id       uuid references schools(id) on delete cascade,
  ministry_id     uuid references ministries(id) on delete cascade,
  class_id        uuid references school_classes(id) on delete set null,
  -- pratico: escola/equipe/igreja (prático, outreach); impacto: impacto
  -- evangelístico; evento: evento com público (espetáculo, festa…).
  kind            text not null check (kind in ('pratico', 'impacto', 'evento')),
  title           text not null,
  city            text,
  state           text,
  country         text not null default 'BR',
  starts_on       date not null,
  ends_on         date,
  people_reached  integer check (people_reached >= 0),
  team_size       integer check (team_size >= 0),
  notes           text,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (school_id is null or ministry_id is null),
  check (ends_on is null or ends_on >= starts_on)
);
create index unit_activities_org_date_idx on unit_activities (organization_id, starts_on);
create index unit_activities_school_idx on unit_activities (school_id) where school_id is not null;
create index unit_activities_ministry_idx on unit_activities (ministry_id) where ministry_id is not null;

-- ── Fechamento anual ────────────────────────────────────────────────────
create table annual_reports (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  year            integer not null,
  period_start    date not null,
  period_end      date not null,
  deadline        date not null,
  status          text not null default 'aberto' check (status in ('aberto', 'encerrado')),
  -- [{id, label, type: 'texto'|'numero', scope: 'todas'|'escolas'|'ministerios'}]
  extra_questions jsonb not null default '[]'::jsonb,
  opened_by       uuid references auth.users(id) on delete set null,
  opened_at       timestamptz not null default now(),
  closed_by       uuid references auth.users(id) on delete set null,
  closed_at       timestamptz,
  unique (organization_id, year),
  check (period_end >= period_start)
);

-- Balanço de cada unidade dentro do fechamento.
create table annual_report_units (
  id                 uuid primary key default gen_random_uuid(),
  report_id          uuid not null references annual_reports(id) on delete cascade,
  organization_id    uuid not null references organizations(id) on delete cascade,
  school_id          uuid references schools(id) on delete cascade,
  ministry_id        uuid references ministries(id) on delete cascade,
  status             text not null default 'pendente' check (status in ('pendente', 'rascunho', 'confirmado')),
  -- Pessoas atendidas no ano (ex.: alunos de um projeto social).
  people_served      integer check (people_served >= 0),
  activities_offered text,
  highlights         text,
  answers            jsonb not null default '{}'::jsonb,
  updated_by         uuid references auth.users(id) on delete set null,
  confirmed_by       uuid references auth.users(id) on delete set null,
  confirmed_at       timestamptz,
  last_reminder_at   timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check ((school_id is null) <> (ministry_id is null))
);
create unique index annual_report_units_school_idx on annual_report_units (report_id, school_id) where school_id is not null;
create unique index annual_report_units_ministry_idx on annual_report_units (report_id, ministry_id) where ministry_id is not null;

-- Seções da página do balanço. As fixas têm `key` (o sistema calcula o
-- conteúdo); as criadas pela base têm key nulo. Título editável, ordem e
-- "ocultar" por fechamento.
create table annual_report_sections (
  id              uuid primary key default gen_random_uuid(),
  report_id       uuid not null references annual_reports(id) on delete cascade,
  organization_id uuid not null references organizations(id) on delete cascade,
  key             text,
  title           text not null,
  kind            text not null default 'numeros' check (kind in ('numeros', 'lista', 'texto')),
  position        integer not null default 0,
  hidden          boolean not null default false,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (report_id, key)
);

-- Dados inseridos à mão pela base em qualquer seção (mini formulário).
create table annual_report_items (
  id              uuid primary key default gen_random_uuid(),
  section_id      uuid not null references annual_report_sections(id) on delete cascade,
  organization_id uuid not null references organizations(id) on delete cascade,
  label           text not null,
  value           numeric,
  value_suffix    text,
  detail          text,
  position        integer not null default 0,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index annual_report_items_section_idx on annual_report_items (section_id);

-- Leitura dentro da organização; escrita só pelas server actions (service role).
alter table unit_activities enable row level security;
alter table annual_reports enable row level security;
alter table annual_report_units enable row level security;
alter table annual_report_sections enable row level security;
alter table annual_report_items enable row level security;

create policy "unit_activities - org read" on unit_activities
  for select using (is_superadmin() or organization_id = auth_organization_id());
create policy "annual_reports - org read" on annual_reports
  for select using (is_superadmin() or organization_id = auth_organization_id());
create policy "annual_report_units - org read" on annual_report_units
  for select using (is_superadmin() or organization_id = auth_organization_id());
create policy "annual_report_sections - org read" on annual_report_sections
  for select using (is_superadmin() or organization_id = auth_organization_id());
create policy "annual_report_items - org read" on annual_report_items
  for select using (is_superadmin() or organization_id = auth_organization_id());
