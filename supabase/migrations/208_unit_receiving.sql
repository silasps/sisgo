-- Quem recebe o dinheiro de cada escola/ministério e o repasse da base.
-- Decisões do usuário (2026-12-27): padrão por unidade, com exceção por evento
-- ou cobrança; a base define a taxa que fica com ela; a unidade recebe na
-- própria conta por plataforma ou chave Pix; o repasse sai quando a secretaria
-- decidir. Regras: src/lib/finance/receiving.ts.

-- Uma linha por unidade; sem escola e sem ministério = regra da base (taxa
-- padrão e chave Pix da base).
create table receiving_rules (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  school_id        uuid references schools(id) on delete cascade,
  ministry_id      uuid references ministries(id) on delete cascade,
  receiver         text not null default 'base' check (receiver in ('base', 'own')),
  -- O que fica com a base. Nulo na unidade = usa a taxa padrão da base.
  fee_percent      numeric(5, 2) check (fee_percent between 0 and 100),
  fee_fixed        numeric(10, 2) check (fee_fixed >= 0),
  pix_key          text,
  pix_key_type     text,
  pix_beneficiary  text,
  -- Plataforma própria da unidade (mesmo formato de school_payment_settings).
  provider         text,
  credentials      jsonb not null default '{}'::jsonb,
  webhook_token    text,
  enabled          boolean not null default false,
  updated_by       uuid,
  updated_at       timestamptz not null default now(),
  check (school_id is null or ministry_id is null),
  unique nulls not distinct (organization_id, school_id, ministry_id)
);

-- Exceção num evento ou numa cobrança; nulo = padrão da unidade.
alter table schools add column if not exists receive_override text check (receive_override in ('base', 'own'));

alter table finance_charges
  add column if not exists school_id uuid references schools(id) on delete set null,
  add column if not exists ministry_id uuid references ministries(id) on delete set null,
  add column if not exists receive_override text check (receive_override in ('base', 'own'));

-- Conta que gerou a cobrança: nulo = base; senão, a plataforma da unidade.
-- Sem chave estrangeira de propósito: apagar a unidade não pode fazer uma
-- cobrança dela passar a ser conferida na conta da base.
alter table school_application_payments add column if not exists receiving_rule_id uuid;

create table unit_payouts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  school_id        uuid references schools(id) on delete restrict,
  ministry_id      uuid references ministries(id) on delete restrict,
  amount           numeric(12, 2) not null check (amount > 0),
  paid_on          date not null,
  method           text,
  notes            text,
  proof_path       text,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  check ((school_id is null) <> (ministry_id is null))
);

-- Um recebimento por origem (inscrição ou cobrança). fee_amount fica com a
-- base; net_amount é o devido à unidade quando quem recebeu foi a base.
create table unit_receipts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  source           text not null check (source in ('inscricao', 'cobranca')),
  source_id        uuid not null,
  school_id        uuid references schools(id) on delete restrict,
  ministry_id      uuid references ministries(id) on delete restrict,
  description      text not null,
  receiver         text not null check (receiver in ('base', 'own')),
  gross_amount     numeric(12, 2) not null check (gross_amount > 0),
  fee_amount       numeric(12, 2) not null default 0,
  net_amount       numeric(12, 2) not null,
  method           text,
  received_on      date not null,
  payout_id        uuid references unit_payouts(id) on delete restrict,
  reversed_at      timestamptz,
  reversed_by      uuid,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  check (school_id is null or ministry_id is null),
  check (gross_amount = fee_amount + net_amount),
  unique (source, source_id)
);

create index idx_unit_receipts_open on unit_receipts (organization_id, school_id, ministry_id)
  where receiver = 'base' and payout_id is null and reversed_at is null;
create index idx_unit_receipts_payout on unit_receipts (payout_id) where payout_id is not null;
create index idx_unit_payouts_unit on unit_payouts (organization_id, school_id, ministry_id, paid_on desc);

-- Sem policy: só o servidor lê e escreve (service role), depois de conferir quem pede.
alter table receiving_rules enable row level security;
alter table unit_payouts enable row level security;
alter table unit_receipts enable row level security;

-- Caixa próprio ativo da unidade (nulo se não tiver).
create or replace function unit_cash_scope(p_org uuid, p_school uuid, p_ministry uuid) returns uuid
language sql stable set search_path = public as $$
  select id from finance_cash_scopes
  where organization_id = p_org and enabled
    and ((p_school is not null and school_id = p_school) or (p_ministry is not null and ministry_id = p_ministry))
  limit 1
$$;

-- Registra o recebimento e o lançamento no caixa de quem recebeu. Repetir a
-- mesma origem não faz nada (webhook e tela podem chegar juntos).
create or replace function register_unit_receipt(
  p_org uuid, p_source text, p_source_id uuid, p_school uuid, p_ministry uuid, p_description text,
  p_receiver text, p_gross numeric, p_fee_percent numeric, p_fee_fixed numeric,
  p_method text, p_received_on date, p_user uuid
) returns uuid
language plpgsql set search_path = public as $$
declare
  v_fee numeric(12, 2) := 0;
  v_gross numeric(12, 2) := round(p_gross, 2);
  v_scope uuid;
  v_id uuid;
begin
  if p_receiver = 'base' then
    -- Sem unidade (evento da própria base), tudo é da base.
    v_fee := case when p_school is null and p_ministry is null then v_gross
      else least(v_gross, round(v_gross * coalesce(p_fee_percent, 0) / 100 + coalesce(p_fee_fixed, 0), 2)) end;
  end if;

  insert into unit_receipts (organization_id, source, source_id, school_id, ministry_id, description, receiver,
    gross_amount, fee_amount, net_amount, method, received_on, created_by)
  values (p_org, p_source, p_source_id, p_school, p_ministry, p_description, p_receiver,
    v_gross, v_fee, v_gross - v_fee, p_method, p_received_on, p_user)
  on conflict (source, source_id) do nothing
  returning id into v_id;
  if v_id is null then return null; end if;

  if p_receiver = 'own' then
    v_scope := unit_cash_scope(p_org, p_school, p_ministry);
    -- Dinheiro que não passou pela base e unidade sem caixa próprio: só o extrato.
    if v_scope is null then return v_id; end if;
  end if;
  insert into financial_transactions (organization_id, description, amount, type, category, date, status,
    school_id, ministry_id, cash_scope_id, payment_method, reference_code, created_by)
  values (p_org, p_description, v_gross, 'income', case p_source when 'inscricao' then 'Inscrições' else 'Cobranças' end,
    p_received_on, 'paid', p_school, p_ministry, v_scope, p_method, 'recebimento:' || v_id, p_user);
  return v_id;
end $$;

-- Estorno (inscrição cancelada, dinheiro devolvido). Já repassado: desfaça o repasse antes.
create or replace function reverse_unit_receipt(p_org uuid, p_receipt uuid, p_user uuid) returns void
language plpgsql set search_path = public as $$
begin
  update unit_receipts set reversed_at = now(), reversed_by = p_user
  where id = p_receipt and organization_id = p_org and payout_id is null and reversed_at is null;
  if not found then raise exception 'receipt_not_open'; end if;
  delete from financial_transactions where organization_id = p_org and reference_code = 'recebimento:' || p_receipt;
end $$;

-- Repasse dos recebimentos escolhidos. Trava as linhas e confere o total que a
-- pessoa viu na tela: dois cliques ou duas pessoas não pagam a mesma coisa.
create or replace function register_unit_payout(
  p_org uuid, p_school uuid, p_ministry uuid, p_receipts uuid[], p_expected numeric,
  p_paid_on date, p_method text, p_notes text, p_proof text, p_unit_name text, p_user uuid
) returns uuid
language plpgsql set search_path = public as $$
declare
  v_total numeric(12, 2);
  v_count int;
  v_id uuid;
  v_scope uuid;
begin
  select coalesce(sum(net_amount), 0), count(*) into v_total, v_count from (
    select net_amount from unit_receipts
    where id = any (p_receipts) and organization_id = p_org
      and school_id is not distinct from p_school and ministry_id is not distinct from p_ministry
      and receiver = 'base' and payout_id is null and reversed_at is null
    for update
  ) r;
  if v_count = 0 or v_count <> (select count(distinct x) from unnest(p_receipts) x) or v_total <> round(p_expected, 2) then
    raise exception 'payout_changed';
  end if;

  insert into unit_payouts (organization_id, school_id, ministry_id, amount, paid_on, method, notes, proof_path, created_by)
  values (p_org, p_school, p_ministry, v_total, p_paid_on, p_method, p_notes, p_proof, p_user) returning id into v_id;
  update unit_receipts set payout_id = v_id where id = any (p_receipts);

  insert into financial_transactions (organization_id, description, amount, type, category, date, status,
    school_id, ministry_id, payment_method, reference_code, created_by)
  values (p_org, 'Repasse para ' || p_unit_name, v_total, 'expense', 'Repasses', p_paid_on, 'paid',
    p_school, p_ministry, p_method, 'repasse:' || v_id, p_user);
  v_scope := unit_cash_scope(p_org, p_school, p_ministry);
  if v_scope is not null then
    insert into financial_transactions (organization_id, description, amount, type, category, date, status,
      school_id, ministry_id, cash_scope_id, payment_method, reference_code, created_by)
    values (p_org, 'Repasse da base', v_total, 'income', 'Repasses', p_paid_on, 'paid',
      p_school, p_ministry, v_scope, p_method, 'repasse:' || v_id, p_user);
  end if;
  return v_id;
end $$;

-- Repasse registrado por engano: os recebimentos voltam a ficar em aberto.
create or replace function undo_unit_payout(p_org uuid, p_payout uuid) returns void
language plpgsql set search_path = public as $$
begin
  perform 1 from unit_payouts where id = p_payout and organization_id = p_org for update;
  if not found then raise exception 'payout_not_found'; end if;
  update unit_receipts set payout_id = null where payout_id = p_payout;
  delete from financial_transactions where organization_id = p_org and reference_code = 'repasse:' || p_payout;
  delete from unit_payouts where id = p_payout;
end $$;

revoke execute on function
  unit_cash_scope(uuid, uuid, uuid),
  register_unit_receipt(uuid, text, uuid, uuid, uuid, text, text, numeric, numeric, numeric, text, date, uuid),
  reverse_unit_receipt(uuid, uuid, uuid),
  register_unit_payout(uuid, uuid, uuid, uuid[], numeric, date, text, text, text, text, uuid),
  undo_unit_payout(uuid, uuid)
from public, anon, authenticated;
grant execute on function
  unit_cash_scope(uuid, uuid, uuid),
  register_unit_receipt(uuid, text, uuid, uuid, uuid, text, text, numeric, numeric, numeric, text, date, uuid),
  reverse_unit_receipt(uuid, uuid, uuid),
  register_unit_payout(uuid, uuid, uuid, uuid[], numeric, date, text, text, text, text, uuid),
  undo_unit_payout(uuid, uuid)
to service_role;
