-- "Desfazer" uma recomendação pulada também tira o avanço manual registrado.
-- Quem desfez antes dessa regra (28/12) ficou com o avanço sobrando no topo,
-- e a barra adiante, sem a etapa estar pulada nem respondida.
delete from public.pipeline_stage_advances p
using public.staff_applications a
where p.application_type = 'obreiro'
  and p.application_id = a.id
  and a.status in ('rascunho', 'enviado', 'pendente', 'em_analise')
  and ((p.to_stage = 'Recomendação do amigo' and a.amigo_reference_skip_reason is null
        and not exists (select 1 from public.reference_forms r
          where r.staff_application_id = a.id and r.type = 'amigo' and r.status = 'enviado'))
    or (p.to_stage = 'Recomendação do pastor' and a.pastor_reference_skip_reason is null
        and not exists (select 1 from public.reference_forms r
          where r.staff_application_id = a.id and r.type = 'pastor' and r.status = 'enviado')));
