-- Pix automático nas inscrições de evento (form_config.event_form.payment_mode
-- = 'automatico'). A base configura o gateway (Asaas, mesmo padrão da
-- lavanderia) em Configurações; sem gateway pronto, o formulário cai no Pix
-- manual com comprovante. Regras: src/lib/school/eventPayments.ts.

create table school_payment_settings (
  organization_id     uuid primary key references organizations(id) on delete cascade,
  provider            text not null default 'asaas' check (provider in ('asaas')),
  environment         text not null default 'production' check (environment in ('sandbox', 'production')),
  access_token        text,
  -- Cliente genérico no gateway para as cobranças (o pagador é identificado pelo Pix).
  default_customer_id text,
  webhook_token       text,
  enabled             boolean not null default false,
  updated_at          timestamptz not null default now()
);

-- Uma cobrança por tentativa; a paga conclui o envio da inscrição (e da família).
create table school_application_payments (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references organizations(id) on delete cascade,
  application_id     uuid not null references school_applications(id) on delete cascade,
  amount             numeric(10, 2) not null,
  provider           text not null default 'asaas',
  provider_charge_id text,
  pix_copy_paste     text,
  pix_qr_base64      text,
  status             text not null default 'pending' check (status in ('pending', 'paid', 'cancelled')),
  paid_at            timestamptz,
  created_at         timestamptz not null default now()
);

create index idx_school_application_payments_app on school_application_payments(application_id, status);
create unique index uq_school_application_payments_charge on school_application_payments(provider_charge_id) where provider_charge_id is not null;

alter table school_payment_settings enable row level security;
alter table school_application_payments enable row level security;

-- Configuração guarda o token do gateway: sem policy de leitura (só service role).
create policy "school_application_payments - management read" on school_application_payments
  for select using (
    is_superadmin()
    or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh'))
  );
-- Escrita só pelas server actions e pelo webhook (service role).
