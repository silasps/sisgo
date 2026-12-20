-- Ministério do DH (gestão de pessoas): quem é transferido PARA ele entra só
-- com o aceite do líder de lá — não passa pelo "OK final do DH", que seria o
-- próprio DH aprovando a si mesmo. Marcação separada de `linked_role`: vincular
-- a função 'dh' daria o acesso de DH a todo membro do ministério, e aqui a
-- ideia é só reconhecer qual ministério é o DH.
alter table public.ministries
  add column if not exists is_dh_unit boolean not null default false;

comment on column public.ministries.is_dh_unit is
  'Ministério do DH: transferência para cá vale com o aceite do líder, sem o OK final do DH.';

-- Quem já existe: vinculado à função DH ou chamado simplesmente "DH".
update public.ministries
   set is_dh_unit = true
 where linked_role = 'dh' or upper(trim(name)) = 'DH';
