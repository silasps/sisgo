-- Ingresso com QR Code e check-in de evento (school_type 'evento').
-- Quando a inscrição é aceita, cada pessoa (inclusive cada familiar) ganha um
-- ingresso com token aleatório; o QR guarda a URL /[slug]/ingresso/[token].
-- A equipe do evento e os credenciadores marcados na turma leem o QR na tela
-- de check-in. Modo (só chegada ou um por dia) fica em
-- form_config.event_form.checkin_mode. Regras: src/lib/events/tickets.ts e
-- src/lib/events/checkinAccess.ts.

create table event_tickets (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  class_id        uuid not null references school_classes(id) on delete cascade,
  application_id  uuid not null unique references school_applications(id) on delete cascade,
  person_id       uuid references people(id) on delete set null,
  holder_name     text not null,
  token           text not null unique,
  issued_at       timestamptz not null default now(),
  emailed_at      timestamptz,
  -- Inscrição recusada/cancelada ou participante desligado: o QR passa a dar vermelho.
  revoked_at      timestamptz,
  revoked_reason  text
);

create index idx_event_tickets_class on event_tickets(class_id);

create table event_checkins (
  id                 uuid primary key default gen_random_uuid(),
  ticket_id          uuid not null references event_tickets(id) on delete cascade,
  class_id           uuid not null references school_classes(id) on delete cascade,
  -- Modo "chegada": sempre o dia de início da turma (um check-in só).
  -- Modo "diário": o dia do check-in (um por dia).
  day                date not null,
  checked_in_at      timestamptz not null default now(),
  checked_in_by      uuid references auth.users(id) on delete set null,
  checked_in_by_name text,
  method             text not null default 'qr' check (method in ('qr', 'busca')),
  unique (ticket_id, day)
);

create index idx_event_checkins_class_day on event_checkins(class_id, day, checked_in_at desc);

-- Credenciadores: pessoas com login que o organizador libera só para ler os
-- ingressos daquele evento (não precisam ser da equipe da escola).
create table class_checkin_staff (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  class_id        uuid not null references school_classes(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  added_by        uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (class_id, user_id)
);

create index idx_class_checkin_staff_user on class_checkin_staff(user_id);

alter table event_tickets enable row level security;
alter table event_checkins enable row level security;
alter table class_checkin_staff enable row level security;

create policy "event_tickets - management read" on event_tickets
  for select using (
    is_superadmin()
    or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh'))
  );

create policy "event_checkins - management read" on event_checkins
  for select using (
    is_superadmin()
    or exists (
      select 1 from event_tickets t
      where t.id = event_checkins.ticket_id
        and t.organization_id = auth_organization_id()
        and auth_role() in ('admin_base', 'lider_base', 'dh')
    )
  );

create policy "class_checkin_staff - own or management read" on class_checkin_staff
  for select using (
    is_superadmin()
    or user_id = auth.uid()
    or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh'))
  );
-- Escrita só pelas server actions (service role).
