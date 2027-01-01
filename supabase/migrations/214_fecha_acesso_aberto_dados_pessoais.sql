-- Correção urgente de privacidade. A API pública do banco respondia:
--   * sem login nenhum: leitura e alteração de TODAS as inscrições de aluno
--     (school_applications, políticas "token_*" com a condição `true`);
--   * sem login: alteração de qualquer candidatura de obreiro em rascunho ou
--     enviada, e leitura/gravação nas tabelas financeiras "*_org" e na de
--     acesso de emergência (sem RLS);
--   * com qualquer login da base (até aluno): candidaturas, documentos,
--     contatos e registros de auditoria de todo mundo.
-- Nenhuma tela usa esses caminhos: formulários por link e telas do sistema leem
-- pelo servidor (service_role), que não passa por estas regras.

-- Inscrições de aluno
drop policy if exists "school_applications_token_select" on public.school_applications;
drop policy if exists "school_applications_token_update" on public.school_applications;
drop policy if exists "school_applications_admin_all" on public.school_applications;
create policy "school_applications - management" on public.school_applications for all to authenticated
  using (is_superadmin() or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh')))
  with check (is_superadmin() or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh')));

-- Candidaturas de obreiro (líder de escola/ministério continua com a regra da
-- própria unidade: "- lider_eted" e "- lider_ministerio")
drop policy if exists "staff_applications - all" on public.staff_applications;
drop policy if exists "staff_applications - select" on public.staff_applications;
drop policy if exists "staff_applications - token select" on public.staff_applications;
drop policy if exists "staff_applications - token update" on public.staff_applications;
create policy "staff_applications - management" on public.staff_applications for all to authenticated
  using (is_superadmin() or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh')))
  with check (is_superadmin() or (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh')));

-- Documentos e contatos das pessoas
drop policy if exists "person_documents - all" on public.person_documents;
drop policy if exists "person_documents - select" on public.person_documents;
create policy "person_documents - management" on public.person_documents for all to authenticated
  using (is_superadmin() or (auth_role() in ('admin_base', 'lider_base', 'dh') and exists (
    select 1 from public.people p where p.id = person_documents.person_id and p.organization_id = auth_organization_id())))
  with check (is_superadmin() or (auth_role() in ('admin_base', 'lider_base', 'dh') and exists (
    select 1 from public.people p where p.id = person_documents.person_id and p.organization_id = auth_organization_id())));

drop policy if exists "person_contacts - all" on public.person_contacts;
drop policy if exists "person_contacts - select" on public.person_contacts;
drop policy if exists "novos roles - person_contacts select" on public.person_contacts;
create policy "person_contacts - management" on public.person_contacts for all to authenticated
  using (is_superadmin() or (auth_role() in ('admin_base', 'lider_base', 'dh') and exists (
    select 1 from public.people p where p.id = person_contacts.person_id and p.organization_id = auth_organization_id())))
  with check (is_superadmin() or (auth_role() in ('admin_base', 'lider_base', 'dh') and exists (
    select 1 from public.people p where p.id = person_contacts.person_id and p.organization_id = auth_organization_id())));

-- Acesso de emergência: só pelo servidor
alter table public.person_emergency_access enable row level security;

-- Financeiro: a condição antiga aceitava qualquer instituição ativa
do $$
declare t text;
begin
  foreach t in array array['finance_charges', 'finance_payables', 'finance_price_tables', 'finance_price_items'] loop
    execute format('drop policy if exists %I on public.%I', t || '_org', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (finance_has_role(organization_id, %L::text[])) with check (finance_has_role(organization_id, %L::text[]))',
      t || '_manage', t, '{superadmin,admin_base,lider_base,secretaria}', '{superadmin,admin_base,lider_base,secretaria}');
  end loop;
end $$;

-- Auditoria: gravação só pelo servidor, leitura só da gestão
drop policy if exists "audit_logs - insert" on public.audit_logs;
drop policy if exists "audit_logs - admin_base" on public.audit_logs;
create policy "audit_logs - management read" on public.audit_logs for select to authenticated
  using (organization_id = auth_organization_id() and auth_role() in ('admin_base', 'lider_base', 'dh'));
