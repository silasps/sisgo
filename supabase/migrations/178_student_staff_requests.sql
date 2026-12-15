-- ============================================================
-- SISGO — Migration 178: aluno da ETED pede para servir como obreiro
-- ============================================================
--
-- No fim da fase teórica o aluno pode pedir para servir na instituição.
-- Decisões do usuário (2026-12-15):
--   • o líder da escola informa na turma quando a fase teórica termina
--     (school_classes.theory_ends_on) — antes a turma só tinha início/fim;
--   • o botão aparece 4 semanas antes desse dia, ou antes se o líder liberar
--     (school_classes.staff_request_open), e fica até o fim da turma;
--   • o líder da escola dá o parecer primeiro; depois o pedido vira uma
--     pré-inscrição de obreiro normal (staff_interest_forms), marcada como
--     vinda da ETED, e segue para o DH e o ministério/escola escolhido.

alter table school_classes
  add column if not exists theory_ends_on date,
  add column if not exists staff_request_open boolean not null default false;

create table student_staff_requests (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid not null references organizations(id) on delete cascade,
  person_id               uuid not null references people(id) on delete cascade,
  user_id                 uuid references auth.users(id) on delete set null,
  class_id                uuid references school_classes(id) on delete set null,
  school_id               uuid references schools(id) on delete set null,
  -- Onde quer servir; os dois nulos = "ainda não sei".
  destination_ministry_id uuid references ministries(id) on delete set null,
  destination_school_id   uuid references schools(id) on delete set null,
  motivation              text not null,
  status                  text not null default 'aguardando_lider'
                          check (status in ('aguardando_lider', 'encaminhado', 'cancelado')),
  leader_opinion          text check (leader_opinion in ('recomendo', 'recomendo_ressalvas', 'nao_recomendo')),
  leader_comment          text,
  leader_id               uuid references auth.users(id) on delete set null,
  leader_at               timestamptz,
  staff_interest_form_id  uuid references staff_interest_forms(id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  check (destination_ministry_id is null or destination_school_id is null)
);

-- Um pedido esperando o líder por pessoa.
create unique index student_staff_requests_open_idx
  on student_staff_requests (person_id) where status = 'aguardando_lider';
create index student_staff_requests_school_idx on student_staff_requests (school_id, status);

alter table student_staff_requests enable row level security;
create policy "student_staff_requests - org read" on student_staff_requests
  for select using (is_superadmin() or organization_id = auth_organization_id());

-- A pré-inscrição de obreiro sabe que veio de um aluno (mostra a origem e o
-- parecer do líder da escola em Inscrições e na candidatura).
alter table staff_interest_forms
  add column if not exists student_staff_request_id uuid references student_staff_requests(id) on delete set null;
