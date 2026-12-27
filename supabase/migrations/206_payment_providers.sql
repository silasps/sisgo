-- Pagamento automático das inscrições de evento com várias plataformas (a 191
-- só aceitava o Asaas). A lista de plataformas e os campos de cada uma ficam em
-- src/lib/payments/providers.ts, por isso o check no banco sai: plataforma nova
-- não precisa de migration.

alter table school_payment_settings
  drop constraint if exists school_payment_settings_provider_check,
  -- { "<plataforma>": { "environment": "production", "<campo>": "<valor>" } }
  -- Guarda uma entrada por plataforma: trocar não apaga a anterior, e uma
  -- cobrança antiga continua sendo conferida na plataforma onde foi gerada.
  add column if not exists credentials jsonb not null default '{}'::jsonb;

comment on column school_payment_settings.access_token is 'Sem uso desde a migration 206 (ver credentials).';
comment on column school_payment_settings.default_customer_id is 'Sem uso desde a migration 206 (ver credentials).';
comment on column school_payment_settings.environment is 'Sem uso desde a migration 206 (ver credentials).';

alter table school_application_payments
  -- PayPal e Stripe: página da plataforma onde a pessoa paga (sem QR na tela).
  add column if not exists checkout_url text,
  add column if not exists expires_at timestamptz;
