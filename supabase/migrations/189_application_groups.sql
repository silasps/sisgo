-- 189: inscrição de família no formulário de evento (src/app/[slug]/formulario/[token]/evento).
-- O responsável faz UMA inscrição com todos da família; no envio, cada
-- familiar vira uma school_applications própria (aparece numa linha
-- separada em Inscrições), todas ligadas pelo group_id = id da inscrição do
-- responsável. Individual = group_id null.
alter table school_applications
  add column if not exists group_id uuid references school_applications(id) on delete set null,
  add column if not exists group_role text
    check (group_role in ('responsavel', 'conjuge', 'filho', 'dependente'));

create index if not exists school_applications_group_id_idx
  on school_applications (group_id) where group_id is not null;

-- Quartos de família por turma (nº de FAMÍLIAS, não de pessoas) — mesmo
-- padrão de quota_casais (166). Null = sem limite. Ver classCapacity.ts.
alter table school_classes
  add column if not exists quota_familias int;
