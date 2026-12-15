-- ============================================================
-- SISGO — Migration 177: histórico de movimentação + passagens entre
-- instituições pelo CPF
-- ============================================================
--
-- 1. person_unit_events: toda entrada/saída de equipe (ministry_members,
--    school_staff) e de liderança (ministry_leaders, school_leaders) vira
--    um evento, gravado por gatilho no banco — pega qualquer caminho que
--    mexa nessas tabelas (Quadro de Obreiros, transferência, desligamento,
--    afastamento, import…) sem depender de cada tela lembrar de registrar.
--    Os processos (aprovação, transferência, afastamento, desligamento)
--    já têm tabela própria; a linha do tempo junta tudo na leitura
--    (src/lib/staff/movementHistory.ts).
--
-- 2. Passagens entre instituições: quando alguém se inscreve, o SISGO
--    procura o CPF nas outras organizações e mostra à que recebe a
--    inscrição só instituição, vínculo (aluno/obreiro), período e o contato
--    de referência — nunca o cadastro em si (decisão do usuário: ver tudo
--    seria antiético). A busca por CPF é uma função que só o servidor
--    (service role) pode chamar.

-- ── 1. Eventos de equipe e liderança ─────────────────────────────────────

create table person_unit_events (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  person_id       uuid not null references people(id) on delete cascade,
  unit_type       text not null check (unit_type in ('ministry', 'school')),
  unit_id         uuid,
  -- Nome guardado no momento do evento: a unidade pode ser renomeada ou
  -- apagada depois, e o histórico não pode mudar junto.
  unit_name       text,
  event           text not null check (event in ('entrou', 'saiu', 'assumiu_lideranca', 'deixou_lideranca')),
  occurred_at     timestamptz not null default now(),
  actor_id        uuid,
  source          text not null default 'trigger' check (source in ('trigger', 'backfill'))
);

create index person_unit_events_person_idx on person_unit_events (person_id, occurred_at desc);
create index person_unit_events_org_idx on person_unit_events (organization_id, occurred_at desc);

alter table person_unit_events enable row level security;
create policy "person_unit_events - org read" on person_unit_events
  for select using (is_superadmin() or organization_id = auth_organization_id());

-- Equipe: ministry_members / school_staff
create or replace function log_unit_member_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row       record;
  v_event     text;
  v_at        timestamptz := now();
  v_unit_type text;
  v_unit_id   uuid;
  v_org       uuid;
  v_name      text;
begin
  if tg_op = 'INSERT' then
    if not new.active then return null; end if;
    v_row := new;
    v_event := 'entrou';
    -- Import/cadastro retroativo: respeita a data de entrada informada.
    if tg_table_name = 'ministry_members' then
      if new.joined_at is not null and new.joined_at < current_date then
        v_at := new.joined_at::timestamptz + interval '12 hours';
      end if;
    elsif new.joined_at is not null and new.joined_at < now() then
      v_at := new.joined_at;
    end if;
  elsif tg_op = 'UPDATE' then
    if old.active is not distinct from new.active then return null; end if;
    v_row := new;
    v_event := case when new.active then 'entrou' else 'saiu' end;
  else
    if not old.active then return null; end if;
    v_row := old;
    v_event := 'saiu';
  end if;

  if tg_table_name = 'ministry_members' then
    v_unit_type := 'ministry';
    v_unit_id := v_row.ministry_id;
    select organization_id, name into v_org, v_name from ministries where id = v_unit_id;
  else
    v_unit_type := 'school';
    v_unit_id := v_row.school_id;
    select organization_id, name into v_org, v_name from schools where id = v_unit_id;
  end if;
  if v_org is null then return null; end if;

  insert into person_unit_events (organization_id, person_id, unit_type, unit_id, unit_name, event, occurred_at, actor_id)
  values (v_org, v_row.person_id, v_unit_type, v_unit_id, v_name, v_event, v_at, auth.uid());
  return null;
end;
$$;

create trigger ministry_members_history
  after insert or update of active or delete on ministry_members
  for each row execute function log_unit_member_event();
create trigger school_staff_history
  after insert or update of active or delete on school_staff
  for each row execute function log_unit_member_event();

-- Liderança: ministry_leaders / school_leaders (por user_id → pessoa pelo
-- staff_profiles da mesma organização)
create or replace function log_unit_leader_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row       record;
  v_person    uuid;
  v_unit_type text;
  v_unit_id   uuid;
  v_name      text;
begin
  if tg_op = 'INSERT' then v_row := new; else v_row := old; end if;

  select person_id into v_person from staff_profiles
    where user_id = v_row.user_id and organization_id = v_row.organization_id
    order by active desc limit 1;
  if v_person is null then return null; end if;

  if tg_table_name = 'ministry_leaders' then
    v_unit_type := 'ministry';
    v_unit_id := v_row.ministry_id;
    select name into v_name from ministries where id = v_unit_id;
  else
    v_unit_type := 'school';
    v_unit_id := v_row.school_id;
    select name into v_name from schools where id = v_unit_id;
  end if;

  insert into person_unit_events (organization_id, person_id, unit_type, unit_id, unit_name, event, actor_id)
  values (v_row.organization_id, v_person, v_unit_type, v_unit_id, v_name,
          case when tg_op = 'INSERT' then 'assumiu_lideranca' else 'deixou_lideranca' end, auth.uid());
  return null;
end;
$$;

create trigger ministry_leaders_history
  after insert or delete on ministry_leaders
  for each row execute function log_unit_leader_event();
create trigger school_leaders_history
  after insert or delete on school_leaders
  for each row execute function log_unit_leader_event();

-- Carga do que já existe (datas que o banco já conhece).
insert into person_unit_events (organization_id, person_id, unit_type, unit_id, unit_name, event, occurred_at, source)
select m.organization_id, mm.person_id, 'ministry', mm.ministry_id, m.name, 'entrou',
       mm.joined_at::timestamptz + interval '12 hours', 'backfill'
from ministry_members mm join ministries m on m.id = mm.ministry_id
where mm.joined_at is not null;

insert into person_unit_events (organization_id, person_id, unit_type, unit_id, unit_name, event, occurred_at, source)
select m.organization_id, mm.person_id, 'ministry', mm.ministry_id, m.name, 'saiu',
       mm.left_at::timestamptz + interval '12 hours', 'backfill'
from ministry_members mm join ministries m on m.id = mm.ministry_id
where mm.left_at is not null and not mm.active;

insert into person_unit_events (organization_id, person_id, unit_type, unit_id, unit_name, event, occurred_at, source)
select s.organization_id, ss.person_id, 'school', ss.school_id, s.name, 'entrou', ss.joined_at, 'backfill'
from school_staff ss join schools s on s.id = ss.school_id
where ss.joined_at is not null;

insert into person_unit_events (organization_id, person_id, unit_type, unit_id, unit_name, event, occurred_at, source)
select ml.organization_id, sp.person_id, 'ministry', ml.ministry_id, m.name, 'assumiu_lideranca', ml.created_at, 'backfill'
from ministry_leaders ml
join ministries m on m.id = ml.ministry_id
join lateral (
  select person_id from staff_profiles where user_id = ml.user_id and organization_id = ml.organization_id
  order by active desc limit 1
) sp on true;

insert into person_unit_events (organization_id, person_id, unit_type, unit_id, unit_name, event, occurred_at, source)
select sl.organization_id, sp.person_id, 'school', sl.school_id, s.name, 'assumiu_lideranca', sl.created_at, 'backfill'
from school_leaders sl
join schools s on s.id = sl.school_id
join lateral (
  select person_id from staff_profiles where user_id = sl.user_id and organization_id = sl.organization_id
  order by active desc limit 1
) sp on true;

-- ── 2. Passagens entre instituições ──────────────────────────────────────

-- Contato que a instituição indica para pedidos de referência sobre quem
-- passou por ela (Configurações). Sem ele, vale o telefone/e-mail geral.
alter table organizations
  add column if not exists reference_contact_name  text,
  add column if not exists reference_contact_role  text,
  add column if not exists reference_contact_phone text,
  add column if not exists reference_contact_email text;

-- Resultado da consulta feita para uma inscrição (uma por inscrição): o que
-- a instituição que recebe pode ver, já reduzido ao mínimo.
create table cross_org_history_checks (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references organizations(id) on delete cascade,
  application_type    text not null check (application_type in ('obreiro', 'aluno')),
  application_id      uuid not null,
  person_id           uuid references people(id) on delete set null,
  consented           boolean not null default false,
  -- [{ name, city, state, country, links: [{type, from, to}], contact: {...} }]
  places              jsonb not null default '[]'::jsonb,
  -- Outro cadastro com o mesmo CPF dentro da própria instituição (duplicado).
  same_org_person_ids uuid[] not null default '{}',
  checked_at          timestamptz not null default now(),
  notified_at         timestamptz,
  unique (application_type, application_id)
);

create index cross_org_history_checks_person_idx on cross_org_history_checks (person_id);

alter table cross_org_history_checks enable row level security;
create policy "cross_org_history_checks - org read" on cross_org_history_checks
  for select using (is_superadmin() or organization_id = auth_organization_id());

-- Índices pelo CPF só com dígitos, nas três fontes onde ele existe.
create index if not exists person_documents_cpf_digits_idx
  on person_documents ((regexp_replace(number, '\D', '', 'g'))) where type = 'cpf';
create index if not exists staff_applications_cpf_digits_idx
  on staff_applications ((regexp_replace(coalesce(form_data->'s2'->>'cpf', ''), '\D', '', 'g')));
create index if not exists school_applications_cpf_digits_idx
  on school_applications ((regexp_replace(coalesce(form_data->'s5'->>'cpf', ''), '\D', '', 'g')));

-- Pessoas (de qualquer organização) com esse CPF. Só service role: nenhum
-- usuário logado consegue sondar CPF de outra instituição pelo cliente.
create or replace function find_people_by_cpf(p_cpf text)
returns table (organization_id uuid, person_id uuid)
language sql stable security definer set search_path = public as $$
  with d as (select regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g') as cpf)
  select p.organization_id, p.id
    from person_documents pd join people p on p.id = pd.person_id, d
   where length(d.cpf) = 11 and pd.type = 'cpf' and regexp_replace(pd.number, '\D', '', 'g') = d.cpf
  union
  select sa.organization_id, sa.person_id
    from staff_applications sa, d
   where length(d.cpf) = 11 and sa.person_id is not null
     and regexp_replace(coalesce(sa.form_data->'s2'->>'cpf', ''), '\D', '', 'g') = d.cpf
  union
  select ap.organization_id, coalesce(ap.person_id, f.person_id)
    from school_applications ap left join school_interest_forms f on f.id = ap.interest_form_id, d
   where length(d.cpf) = 11 and coalesce(ap.person_id, f.person_id) is not null
     and regexp_replace(coalesce(ap.form_data->'s5'->>'cpf', ''), '\D', '', 'g') = d.cpf
$$;

revoke all on function find_people_by_cpf(text) from public, anon, authenticated;
grant execute on function find_people_by_cpf(text) to service_role;
