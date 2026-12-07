-- Processo de desligamento de obreiro (saída). Antes só existia o
-- desligamento direto do DH (staff_terminations, migration 158). Agora:
--   obreiro envia o formulário de desligamento → líder dá o OK → DH conclui
--   (revoga acesso, gera termo) → entrevista de saída por link sem login.
-- Sem assinatura presencial: o envio do formulário (com declaração aceita) é
-- a formalização — fica registrado quem enviou e quando.
-- Líder também pode iniciar (status aguardando_formulario: o obreiro recebe o
-- aviso e envia o formulário, e o pedido vai direto pro DH).
-- Regras e telas: src/lib/staff/termination.ts.

create table staff_termination_requests (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references organizations(id) on delete cascade,
  person_id              uuid not null references people(id) on delete cascade,
  staff_profile_id       uuid references staff_profiles(id) on delete set null,
  origin                 text not null check (origin in ('obreiro', 'lider')),
  requested_by           uuid references auth.users(id),
  -- Unidade principal onde serve (pra avisar o líder certo).
  school_id              uuid references schools(id) on delete set null,
  ministry_id            uuid references ministries(id) on delete set null,
  status                 text not null check (status in ('aguardando_formulario', 'aguardando_lider', 'aguardando_dh', 'concluido', 'cancelado')),
  -- Formulário do obreiro (null enquanto aguardando_formulario).
  reason_category        text check (reason_category in (
    'mudanca_cidade', 'motivos_pessoais_familiares', 'motivos_financeiros',
    'conflito_interpessoal', 'questao_disciplinar', 'fim_do_compromisso', 'saude', 'outro'
  )),
  reason_text            text,
  talked_to_leader       boolean,
  agrees_with_leadership text check (agrees_with_leadership in ('sim', 'em_parte', 'nao')),
  desired_last_day       date,
  declaration_accepted   boolean not null default false,
  form_submitted_at      timestamptz,
  form_submitted_by      uuid references auth.users(id),
  -- Líder
  leader_reviewed_by     uuid references auth.users(id),
  leader_reviewed_at     timestamptz,
  leader_notes           text,
  -- Cancelamento
  cancelled_by           uuid references auth.users(id),
  cancelled_at           timestamptz,
  cancel_reason          text,
  termination_id         uuid references staff_terminations(id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create index idx_staff_termination_requests_org on staff_termination_requests(organization_id, status);
create index idx_staff_termination_requests_person on staff_termination_requests(person_id);
-- Um processo aberto por pessoa.
create unique index uq_staff_termination_requests_open on staff_termination_requests(person_id)
  where status in ('aguardando_formulario', 'aguardando_lider', 'aguardando_dh');

alter table staff_termination_requests enable row level security;
create policy "staff_termination_requests - org read" on staff_termination_requests
  for select using (is_superadmin() or organization_id = auth_organization_id());
-- Escrita só pelas server actions (service role).

alter table staff_terminations
  add column request_id uuid references staff_termination_requests(id) on delete set null,
  add column agrees_with_leadership text check (agrees_with_leadership in ('sim', 'em_parte', 'nao'));

-- Entrevista de saída: link sem login (token), respostas só pra DH e
-- liderança da base — o líder direto NÃO vê (a pessoa pode estar falando
-- justamente dele; sem esse sigilo o feedback não é sincero).
create table staff_exit_interviews (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  termination_id   uuid not null references staff_terminations(id) on delete cascade,
  person_id        uuid not null references people(id) on delete cascade,
  token            text not null unique default encode(gen_random_bytes(18), 'hex'),
  status           text not null default 'pendente' check (status in ('pendente', 'respondida')),
  answers          jsonb,
  flagged          boolean not null default false,
  flag_reasons     text[],
  filled_by        text check (filled_by in ('pessoa', 'dh')),
  answered_at      timestamptz,
  created_at       timestamptz not null default now()
);

create index idx_staff_exit_interviews_termination on staff_exit_interviews(termination_id);

alter table staff_exit_interviews enable row level security;
create policy "staff_exit_interviews - leadership read" on staff_exit_interviews
  for select using (
    is_superadmin()
    or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh'))
  );

-- Avisos (push). queue_pending_notification já ignora UPDATE sem mudança de
-- status; aqui o payload ganha unidade e nome da pessoa e, no caso do
-- desligamento, o login do próprio obreiro (aviso de "preencha o formulário").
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
                            and user_id is not null limit 1)
    );
  end if;

  insert into notification_events (event_type, payload)
  values (v_event_type, v_payload);

  return new;
end;
$function$;

create trigger trg_notify_staff_termination_request
  after insert or update of status on public.staff_termination_requests
  for each row
  when (new.status in ('aguardando_formulario', 'aguardando_lider', 'aguardando_dh'))
  execute function public.queue_pending_notification('staff_termination_request');

create trigger trg_notify_staff_exit_interview_flagged
  after update of status on public.staff_exit_interviews
  for each row
  when (new.status = 'respondida' and new.flagged)
  execute function public.queue_pending_notification('staff_exit_interview_flagged');
