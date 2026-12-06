-- Pré-inscrição de obreiro (staff_interest_forms) não gerava aviso nenhum:
-- a de aluno (school_interest_forms) tem o trigger trg_notify_interest_form,
-- a de obreiro tinha ficado de fora. Quem respondia ao link de inscrição de
-- obreiro de uma escola/ministério (Quadro de Obreiros → /servir) só era
-- notado se alguém abrisse /inscricoes.
--
--   • novo evento 'staff_interest_form' quando a pré-inscrição chega
--     (status 'pendente': link público ou cadastro manual). O convite direto
--     já nasce em 'formulario_enviado' e é avisado pelo evento da
--     candidatura (staff_application), então fica de fora pra não avisar 2x;
--   • o payload passa a levar ministry_id (pré-inscrição e candidatura de
--     obreiro) — antes só ia school_id e líder de ministério nunca era
--     avisado — e o nome da pessoa na pré-inscrição de obreiro.
--
-- Quem recebe: src/lib/notifications/recipients.ts.

create or replace function public.queue_pending_notification()
returns trigger
language plpgsql
security definer
as $function$
declare
  v_event_type text;
  v_payload    jsonb;
begin
  -- Skip if status didn't actually change on UPDATE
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

  if tg_table_name in ('school_interest_forms', 'student_applications', 'staff_applications', 'staff_interest_forms') then
    v_payload := v_payload || jsonb_build_object('school_id', new.school_id);
  end if;

  if tg_table_name in ('staff_applications', 'staff_interest_forms') then
    v_payload := v_payload || jsonb_build_object('ministry_id', new.ministry_id);
  end if;

  if tg_table_name in ('school_interest_forms', 'staff_interest_forms') then
    v_payload := v_payload || jsonb_build_object('person_name', new.full_name);
  end if;

  insert into notification_events (event_type, payload)
  values (v_event_type, v_payload);

  return new;
end;
$function$;

drop trigger if exists trg_notify_staff_interest_form on public.staff_interest_forms;
create trigger trg_notify_staff_interest_form
  after insert on public.staff_interest_forms
  for each row
  when (new.status = 'pendente')
  execute function public.queue_pending_notification('staff_interest_form');
