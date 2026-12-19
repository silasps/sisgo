-- Link fixo de inscrição de obreiro por unidade (ministério ou escola): o
-- líder gera um link e manda pra quantas pessoas quiser; quem abre se
-- candidata obrigatoriamente pra aquela unidade e vai direto pro formulário
-- definitivo (sem pré-inscrição). "Gerar novo link" desativa o anterior
-- (revoked_at) — quem já começou a inscrição continua normalmente.
-- Regras e telas: src/lib/staff/inviteLinks.ts, inviteLinkActions.ts e
-- src/app/[slug]/inscricao-obreiro/[code].

create table staff_invite_links (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  ministry_id     uuid references ministries(id) on delete cascade,
  school_id       uuid references schools(id) on delete cascade,
  code            text not null unique,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  revoked_at      timestamptz,
  constraint staff_invite_links_one_unit check ((ministry_id is null) <> (school_id is null))
);

-- Um link ativo por unidade.
create unique index staff_invite_links_active_ministry
  on staff_invite_links(ministry_id) where revoked_at is null and ministry_id is not null;
create unique index staff_invite_links_active_school
  on staff_invite_links(school_id) where revoked_at is null and school_id is not null;

-- Só o servidor (service role) lê e grava: o link é resolvido pela página
-- pública e gerenciado por server actions que checam permissão.
alter table staff_invite_links enable row level security;

-- De qual link a inscrição veio (selo "Link de convite" em /inscricoes e
-- contagem de quantas pessoas entraram por ele).
alter table staff_interest_forms
  add column invite_link_id uuid references staff_invite_links(id) on delete set null;

create index idx_staff_interest_forms_invite_link on staff_interest_forms(invite_link_id) where invite_link_id is not null;
