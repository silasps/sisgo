-- Liderança principal: quem lidera mais de um ministério/escola marca qual
-- é a principal (onde tem mais atuação). O próprio líder ou a gestão
-- (superadmin, admin_base, lider_base, dh) definem; cada mudança fica
-- registrada e aparece para o líder em Minha conta ("definida por X em ...").
-- Regras e telas: src/lib/units/primaryLeadership.ts.

alter table organization_users
  add column primary_leadership_type text check (primary_leadership_type in ('school', 'ministry')),
  add column primary_leadership_id   uuid;

create table leadership_primary_changes (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  -- De quem é a liderança principal.
  user_id         uuid not null references auth.users(id) on delete cascade,
  unit_type       text not null check (unit_type in ('school', 'ministry')),
  unit_id         uuid not null,
  unit_name       text not null,
  -- Quem mudou (o próprio líder ou alguém da gestão), com nome e papel da época.
  changed_by      uuid references auth.users(id) on delete set null,
  changed_by_name text,
  changed_by_role text,
  created_at      timestamptz not null default now()
);

create index idx_leadership_primary_changes_user on leadership_primary_changes(organization_id, user_id, created_at desc);

alter table leadership_primary_changes enable row level security;
create policy "leadership_primary_changes - own or management read" on leadership_primary_changes
  for select using (
    is_superadmin()
    or user_id = auth.uid()
    or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh'))
  );
-- Escrita só pelas server actions (service role).
