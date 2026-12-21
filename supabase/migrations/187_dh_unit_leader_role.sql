-- DH e líder do ministério do DH viram uma coisa só (decidido em 2026-12-21):
-- quem lidera o ministério marcado com is_dh_unit tem o papel `dh`, com a
-- mesma visão e as mesmas permissões do DH. O papel passa a se chamar
-- "Líder de Ministério (DH)". Os membros do ministério continuam obreiros
-- comuns (não ganham acesso de DH).
update public.roles
   set label = 'Líder de Ministério (DH)'
 where name = 'dh';

-- Quem já lidera o ministério do DH hoje: mesmo critério de promoteLeaderRole
-- (lib/units/leadership) — só obreiro/aluno/pendente/líder; gestão e serviços
-- mantêm o papel que têm.
update public.organization_users ou
   set role_id = (select id from public.roles where name = 'dh'),
       updated_at = now()
  from public.ministry_leaders ml
  join public.ministries m on m.id = ml.ministry_id
 where m.is_dh_unit
   and ou.user_id = ml.user_id
   and ou.organization_id = m.organization_id
   and ou.role_id in (
     select id from public.roles
      where name in ('obreiro_ministerio', 'pendente_alocacao', 'aluno', 'lider_eted', 'lider_ministerio')
   );
