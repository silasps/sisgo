-- "Avançar etapa manualmente" numa recomendação sem resposta passa a valer
-- como "Pular com justificativa". Aqui, os avanços já feitos em inscrições em
-- andamento. Recomendação respondida fica de fora: essa o DH precisa conferir.
update public.staff_applications a set
  amigo_reference_skip_reason = p.reason,
  amigo_reference_skipped_by = p.advanced_by,
  amigo_reference_skipped_at = p.advanced_at
from (
  select distinct on (application_id) application_id, reason, advanced_by, advanced_at
  from public.pipeline_stage_advances
  where application_type = 'obreiro' and to_stage = 'Recomendação do amigo'
  order by application_id, advanced_at desc
) p
where p.application_id = a.id
  and a.amigo_reference_skip_reason is null
  and a.status in ('rascunho', 'enviado', 'pendente', 'em_analise')
  and not exists (select 1 from public.reference_forms r
    where r.staff_application_id = a.id and r.type = 'amigo' and r.status = 'enviado');

update public.staff_applications a set
  pastor_reference_skip_reason = p.reason,
  pastor_reference_skipped_by = p.advanced_by,
  pastor_reference_skipped_at = p.advanced_at
from (
  select distinct on (application_id) application_id, reason, advanced_by, advanced_at
  from public.pipeline_stage_advances
  where application_type = 'obreiro' and to_stage = 'Recomendação do pastor'
  order by application_id, advanced_at desc
) p
where p.application_id = a.id
  and a.pastor_reference_skip_reason is null
  and a.status in ('rascunho', 'enviado', 'pendente', 'em_analise')
  and not exists (select 1 from public.reference_forms r
    where r.staff_application_id = a.id and r.type = 'pastor' and r.status = 'enviado');
