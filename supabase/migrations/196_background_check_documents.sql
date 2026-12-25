-- Certidão anexada a cada verificação de antecedentes.
--
-- O DH tira a certidão no site do órgão (PF, Polícia Civil, Police
-- Clearance) com os dados da pessoa e anexa aqui. Para as certidões, o
-- arquivo é obrigatório para marcar "Aprovado". Sem ele, a verificação
-- continua pendente: a aprovação do obreiro pede justificativa e a falta fica
-- como pendência no cadastro da pessoa até alguém anexar.
--
-- O arquivo vai para o bucket privado staff-application-documents (migration
-- 119), já reduzido no aparelho antes do envio, com uma miniatura à parte
-- para a visualização rápida. A equipe vê por URL assinada temporária.
alter table background_checks
  add column if not exists document_path          text,
  add column if not exists document_thumb_path    text,
  add column if not exists document_name          text,
  add column if not exists document_mime          text,
  add column if not exists document_size          integer,
  add column if not exists document_original_size integer,
  add column if not exists document_uploaded_at   timestamptz,
  add column if not exists document_uploaded_by   uuid references auth.users(id) on delete set null;

-- Consulta de mandados de prisão no BNMP (Banco Nacional de Medidas Penais e
-- Prisões, CNJ) vira uma verificação própria, com o resultado anexado como as
-- certidões (impresso em PDF ou foto da tela).
alter table background_checks drop constraint if exists background_checks_check_type_check;
alter table background_checks add constraint background_checks_check_type_check check (check_type in (
  'pf_federal',
  'ssp_estadual',
  'bnmp_mandados',
  'police_clearance_estrangeiro',
  'autodeclaracao_conduta',
  'referencia_conduta_menores',
  'outro'
));

-- Inscrições ainda em análise que já têm a certidão da PF ganham a consulta
-- de mandados na lista. As já aprovadas ou encerradas ficam como estão.
insert into background_checks (organization_id, staff_application_id, person_id, check_type, status)
select distinct bc.organization_id, bc.staff_application_id, bc.person_id, 'bnmp_mandados', 'pendente'
from background_checks bc
join staff_applications sa on sa.id = bc.staff_application_id
where bc.check_type = 'pf_federal'
  and sa.status in ('enviado', 'em_analise')
  and not exists (
    select 1 from background_checks x
    where x.staff_application_id = bc.staff_application_id and x.check_type = 'bnmp_mandados'
  );
