-- Quem pode ver e mudar a plataforma de pagamento das inscrições (chaves e
-- certificados que recebem o dinheiro da base). Padrão: secretaria e
-- administrador; o líder da base e o superadmin entram sempre. O líder ajusta
-- em Configurações. Sem linha aqui, vale o padrão.
-- Regras: src/lib/auth/payment-access.ts.

create table payment_settings_access (
  organization_id  uuid primary key references organizations(id) on delete cascade,
  allow_secretaria boolean not null default true,
  allow_admin_base boolean not null default true,
  -- Pessoas liberadas uma a uma, além dos papéis acima. Usuário apagado não
  -- atrapalha: o acesso exige vínculo ativo com a base.
  user_ids         uuid[] not null default '{}',
  updated_by       uuid,
  updated_at       timestamptz not null default now()
);

-- Sem policy: leitura e escrita só pelo servidor (service role), que confere quem pede.
alter table payment_settings_access enable row level security;
