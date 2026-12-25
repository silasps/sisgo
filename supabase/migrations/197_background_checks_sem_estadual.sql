-- A certidão estadual (SSP/Polícia Civil) saiu da lista padrão de
-- verificação de antecedentes (decisão de 25/12/2026: a da Polícia Federal
-- basta; a consulta de mandados do BNMP continua). Tira da lista as estaduais
-- que ninguém começou: ainda pendentes, sem arquivo, sem datas, sem
-- observação e sem alerta, em inscrições que não foram encerradas. As que já
-- têm algum registro (aprovadas, reprovadas, com observação) ficam como
-- histórico.
delete from background_checks bc
using staff_applications sa
where sa.id = bc.staff_application_id
  and bc.check_type = 'ssp_estadual'
  and bc.status = 'pendente'
  and bc.document_path is null
  and bc.issued_at is null
  and bc.expires_at is null
  and coalesce(trim(bc.notes), '') = ''
  and bc.flagged_concern = false
  and sa.status not in ('aprovado', 'reprovado', 'cancelado', 'excluido');
