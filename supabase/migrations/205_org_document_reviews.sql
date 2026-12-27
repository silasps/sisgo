-- Link de conferência: alguém da liderança lê os documentos publicados como o
-- obreiro/aluno vê e responde "está certo" ou "precisa mudar", sem login e sem
-- assinar nada.
create table org_document_reviews (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  token            text not null unique,
  reviewer_name    text not null,
  -- { "<id da versão>": { "status": "ok" | "mudar", "note": text | null, "at": timestamptz } }
  answers          jsonb not null default '{}',
  expires_at       timestamptz not null,
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index org_document_reviews_org_idx on org_document_reviews (organization_id, created_at desc);

-- Só pelas server actions (service role), que conferem o papel ou o token.
alter table org_document_reviews enable row level security;
