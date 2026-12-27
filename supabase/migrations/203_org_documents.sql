-- Documentos da instituição (termo de voluntariado, manual, política de
-- proteção à criança…) com leitura e assinatura digital de obreiros e alunos.
--
-- org_documents: o documento e quem precisa assinar.
-- org_document_versions: o conteúdo (seções escritas aqui ou um PDF). Depois
--   de publicada, a versão não muda: editar é criar outra versão.
-- org_document_signatures: quem assinou qual versão, com o registro (nome,
--   documento, declarações, data, IP, aparelho e código de conferência).
create table org_documents (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references organizations(id) on delete cascade,
  kind                text not null default 'outro',
  title               text not null,
  summary             text,
  -- obreiro | aluno_escola | aluno_seminario
  audience            text[] not null default '{obreiro}',
  requires_signature  boolean not null default true,
  position            integer not null default 0,
  current_version_id  uuid,
  archived_at         timestamptz,
  created_by          uuid references auth.users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint org_documents_audience_check check (audience <@ array['obreiro', 'aluno_escola', 'aluno_seminario'])
);
create index org_documents_org_idx on org_documents (organization_id, position);

create table org_document_versions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  document_id      uuid not null references org_documents(id) on delete cascade,
  version          integer not null,
  status           text not null default 'rascunho' check (status in ('rascunho', 'publicado')),
  -- Título no momento da publicação (o do documento pode mudar depois).
  title            text not null,
  format           text not null default 'secoes' check (format in ('secoes', 'pdf')),
  -- [{ title, body, side: 'ambos' | 'pessoa' | 'instituicao' }]
  sections         jsonb not null default '[]',
  file_path        text,
  file_name        text,
  file_size        integer,
  file_hash        text,
  -- Frases que a pessoa marca ao assinar: ["Li e entendi…"]
  declarations     jsonb not null default '[]',
  content_hash     text,
  requires_resign  boolean not null default true,
  published_at     timestamptz,
  published_by     uuid references auth.users(id) on delete set null,
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (document_id, version)
);
-- Um rascunho por documento.
create unique index org_document_versions_one_draft on org_document_versions (document_id) where status = 'rascunho';

alter table org_documents
  add constraint org_documents_current_version_fk
  foreign key (current_version_id) references org_document_versions(id) on delete set null;

create table org_document_signatures (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references organizations(id) on delete cascade,
  -- Sem cascade: não dá para apagar um documento que alguém já assinou.
  document_id            uuid not null references org_documents(id),
  version_id             uuid not null references org_document_versions(id),
  person_id              uuid references people(id) on delete set null,
  staff_application_id   uuid references staff_applications(id) on delete set null,
  school_application_id  uuid references school_applications(id) on delete set null,
  -- conversa_solicitada: não pôde declarar algo e pediu para falar com o DH.
  status                 text not null default 'assinado' check (status in ('assinado', 'conversa_solicitada')),
  conversation_note      text,
  signer_name            text,
  signer_document_type   text check (signer_document_type in ('cpf', 'passaporte')),
  signer_document        text,
  guardian_name          text,
  guardian_document      text,
  -- Cópia das frases aceitas.
  declarations           jsonb not null default '[]',
  content_hash           text,
  ip                     text,
  user_agent             text,
  opened_at              timestamptz,
  signed_at              timestamptz not null default now(),
  signature_hash         text,
  created_by             uuid references auth.users(id) on delete set null
);
create index org_document_signatures_version_idx on org_document_signatures (version_id);
create index org_document_signatures_document_idx on org_document_signatures (document_id);
create index org_document_signatures_org_idx on org_document_signatures (organization_id);
create index org_document_signatures_person_idx on org_document_signatures (person_id);
create index org_document_signatures_staff_app_idx on org_document_signatures (staff_application_id);
create index org_document_signatures_school_app_idx on org_document_signatures (school_application_id);
-- Uma assinatura por versão para cada inscrição (clique duplo, duas abas).
create unique index org_document_signatures_once_staff on org_document_signatures (version_id, staff_application_id)
  where status = 'assinado' and staff_application_id is not null;
create unique index org_document_signatures_once_school on org_document_signatures (version_id, school_application_id)
  where status = 'assinado' and school_application_id is not null;
create unique index org_document_signatures_once_account on org_document_signatures (version_id, person_id)
  where status = 'assinado' and staff_application_id is null and school_application_id is null and person_id is not null;

-- Versão publicada é imutável.
create or replace function org_document_versions_lock() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.status = 'publicado'
    and (to_jsonb(new) - 'published_by' - 'created_by') is distinct from (to_jsonb(old) - 'published_by' - 'created_by') then
    raise exception 'Versão publicada não pode ser alterada; crie uma nova versão.';
  end if;
  return new;
end $$;
create trigger org_document_versions_lock before update on org_document_versions
  for each row execute function org_document_versions_lock();

-- Assinatura não se altera: só o vínculo com a pessoa/inscrição muda.
create or replace function org_document_signatures_lock() returns trigger
language plpgsql set search_path = public as $$
begin
  if (to_jsonb(new) - 'person_id' - 'staff_application_id' - 'school_application_id' - 'created_by')
    is distinct from (to_jsonb(old) - 'person_id' - 'staff_application_id' - 'school_application_id' - 'created_by') then
    raise exception 'Assinatura registrada não pode ser alterada.';
  end if;
  return new;
end $$;
create trigger org_document_signatures_lock before update on org_document_signatures
  for each row execute function org_document_signatures_lock();

-- Quantas vezes a pessoa já adiou o aviso de documentos pendentes.
alter table organization_users add column if not exists document_reminder_skips integer not null default 0;

-- Leitura direta só da gestão; as telas e a escrita passam pelas server
-- actions (service role), que conferem de quem é o documento.
alter table org_documents enable row level security;
alter table org_document_versions enable row level security;
alter table org_document_signatures enable row level security;

create policy "org_documents - management read" on org_documents
  for select using (is_superadmin() or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh')));
create policy "org_document_versions - management read" on org_document_versions
  for select using (is_superadmin() or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh')));
create policy "org_document_signatures - management read" on org_document_signatures
  for select using (is_superadmin() or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh')));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-documents', 'org-documents', false, 10485760, array['application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
