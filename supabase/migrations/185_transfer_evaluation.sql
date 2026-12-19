-- Ao pedir a transferência ("Transferir" no Quadro de Obreiros), o líder que
-- envia avalia o período da pessoa no ministério: notas de 0 a 10 por
-- critério (`evaluation`) e um relato descritivo obrigatório
-- (`sender_report`). O motivo da saída continua em `reason` (agora
-- obrigatório pelo app). O líder que recebe e o DH veem isso pra decidir.
-- Pedidos antigos ficam sem avaliação (colunas nulas).

ALTER TABLE ministry_transfers
  ADD COLUMN IF NOT EXISTS evaluation jsonb,
  ADD COLUMN IF NOT EXISTS sender_report text;

COMMENT ON COLUMN ministry_transfers.evaluation IS
  'Notas do líder que envia: [{key, label, score 0-10}] (ver src/lib/staff/transferEvaluation.ts).';
COMMENT ON COLUMN ministry_transfers.sender_report IS
  'Relato descritivo do líder que envia sobre a pessoa (obrigatório desde a migration 185).';
