-- Antecedentes: a checagem de referência de conduta com menores sai da lista
-- padrão (decisão de 25/12/2026; ficam a certidão da PF, a consulta de
-- mandados no BNMP e a autodeclaração). Tira só as que ninguém começou, nas
-- inscrições ainda abertas; as que já têm algum registro continuam como
-- histórico.
delete from public.background_checks bc
where bc.check_type = 'referencia_conduta_menores'
  and bc.status = 'pendente'
  and bc.document_path is null
  and bc.issued_at is null
  and bc.expires_at is null
  and coalesce(btrim(bc.notes), '') = ''
  and bc.flagged_concern = false
  and exists (
    select 1 from public.staff_applications sa
    where sa.id = bc.staff_application_id
      and sa.status not in ('aprovado', 'reprovado', 'cancelado', 'excluido')
  );
