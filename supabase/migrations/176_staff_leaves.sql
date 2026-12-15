-- Afastamento temporário e desligamento temporário de obreiro (até 3 meses),
-- ao lado do desligamento definitivo (migration 175). Mesmo processo de
-- pedido: obreiro envia (ou líder inicia) → OK do líder → DH conclui — o
-- pedido ganha um `kind`.
--   desligamento_temporario: sem taxa de ligação, sem termos de obreiro
--     ligado, login só consulta; sai da hospedagem/unidades/lideranças (o
--     snapshot guarda tudo pra devolver se voltar no prazo). Vencido → vira
--     desligamento definitivo automático (volta só pela ligação de novo).
--   afastamento: continua ligado (taxa, termos, equipe, liderança); quarto
--     opcional. Vencido → pendência do DH (retorno, prorrogação ou desligar).
-- Regras e telas: src/lib/staff/leave.ts.

alter table staff_termination_requests
  add column kind text not null default 'definitivo'
    check (kind in ('definitivo', 'desligamento_temporario', 'afastamento')),
  add column leave_ends_on date,
  add column keep_room boolean;

create table staff_leaves (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references organizations(id) on delete cascade,
  person_id         uuid not null references people(id) on delete cascade,
  staff_profile_id  uuid references staff_profiles(id) on delete set null,
  request_id        uuid references staff_termination_requests(id) on delete set null,
  kind              text not null check (kind in ('desligamento_temporario', 'afastamento')),
  starts_on         date not null,
  ends_on           date not null,
  -- ativo: em curso · vencido: afastamento passou do prazo (pendência do DH)
  -- retornou: voltou · convertido: temporário vencido virou definitivo
  -- encerrado: afastamento terminou em desligamento definitivo
  status            text not null default 'ativo'
    check (status in ('ativo', 'vencido', 'retornou', 'convertido', 'encerrado')),
  keep_room         boolean not null default true,
  -- Desligamento temporário: o que foi desfeito (papel, unidades,
  -- lideranças), pra devolver no retorno.
  snapshot          jsonb not null default '{}'::jsonb,
  -- Prorrogações do DH (afastamento): [{ from, to, by, at }]
  extensions        jsonb not null default '[]'::jsonb,
  reason_category   text,
  reason_text       text,
  created_by        uuid references auth.users(id),
  reminder_sent_at  timestamptz,
  expired_at        timestamptz,
  returned_at       timestamptz,
  returned_by       uuid references auth.users(id),
  termination_id    uuid references staff_terminations(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  -- Limite de 3 meses de cada vez (prorrogação conta a partir do fim
  -- anterior) é validado no app — src/lib/staff/leave.ts (maxLeaveEnd).
  check (ends_on >= starts_on)
);

create index idx_staff_leaves_org on staff_leaves(organization_id, status);
create index idx_staff_leaves_person on staff_leaves(person_id);
create index idx_staff_leaves_due on staff_leaves(ends_on) where status = 'ativo';
-- Um período em aberto por pessoa.
create unique index uq_staff_leaves_open on staff_leaves(person_id) where status in ('ativo', 'vencido');

alter table staff_leaves enable row level security;
create policy "staff_leaves - org read" on staff_leaves
  for select using (is_superadmin() or organization_id = auth_organization_id());
-- Escrita só pelas server actions/cron (service role).

-- Aviso do pedido: o payload ganha o tipo (afastamento / temporário /
-- definitivo) pra o texto do push falar a coisa certa.
create or replace function public.queue_pending_notification()
returns trigger
language plpgsql
security definer
as $function$
declare
  v_event_type text;
  v_payload    jsonb;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;

  v_event_type := tg_argv[0];

  v_payload := jsonb_build_object(
    'table_name',      tg_table_name,
    'operation',       tg_op,
    'record_id',       new.id,
    'organization_id', new.organization_id,
    'old_status',      case when tg_op = 'UPDATE' then old.status else null end,
    'new_status',      new.status
  );

  if tg_table_name in ('school_interest_forms', 'student_applications', 'staff_applications', 'staff_interest_forms', 'staff_termination_requests') then
    v_payload := v_payload || jsonb_build_object('school_id', new.school_id);
  end if;

  if tg_table_name in ('staff_applications', 'staff_interest_forms', 'staff_termination_requests') then
    v_payload := v_payload || jsonb_build_object('ministry_id', new.ministry_id);
  end if;

  if tg_table_name in ('school_interest_forms', 'staff_interest_forms') then
    v_payload := v_payload || jsonb_build_object('person_name', new.full_name);
  end if;

  if tg_table_name in ('staff_termination_requests', 'staff_exit_interviews') then
    v_payload := v_payload || jsonb_build_object(
      'person_name', (select full_name from people where id = new.person_id)
    );
  end if;

  if tg_table_name = 'staff_termination_requests' then
    v_payload := v_payload || jsonb_build_object(
      'person_user_id', (select user_id from staff_profiles
                          where person_id = new.person_id and organization_id = new.organization_id
                            and user_id is not null limit 1),
      'kind', new.kind
    );
  end if;

  insert into notification_events (event_type, payload)
  values (v_event_type, v_payload);

  return new;
end;
$function$;
