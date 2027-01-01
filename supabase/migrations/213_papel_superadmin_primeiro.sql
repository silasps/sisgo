-- Quem tem mais de um papel ativo (ex.: superadmin que também é obreiro):
-- auth_role() pegava "o primeiro que viesse", então o superadmin podia ser lido
-- como obreiro e as regras de acesso escondiam dados dele (o Início da
-- hospitalidade mostrava 6 pedidos em vez de 7). O superadmin passa a valer
-- sempre, e a instituição vem do vínculo que tem uma.
create or replace function public.auth_role()
returns text
language sql
stable security definer
as $$
  select r.name
  from organization_users ou
  join roles r on r.id = ou.role_id
  where ou.user_id = auth.uid() and ou.active = true
  order by (r.name = 'superadmin') desc
  limit 1;
$$;

create or replace function public.auth_organization_id()
returns uuid
language sql
stable security definer
as $$
  select organization_id
  from organization_users
  where user_id = auth.uid() and active = true
  order by organization_id nulls last
  limit 1;
$$;
