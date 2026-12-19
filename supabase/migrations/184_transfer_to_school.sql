-- "Transferir" no Quadro de Obreiros do ministério (ministry_transfers) pode
-- mandar a pessoa para uma ESCOLA, não só para outro ministério — escola é
-- uma unidade como o ministério. A origem continua sendo o ministério (o
-- botão fica na equipe dele). O líder da escola de destino aceita ou recusa
-- na equipe da escola e o DH dá o OK final em /processos, igual ao destino
-- ministério.

ALTER TABLE ministry_transfers
  ADD COLUMN IF NOT EXISTS to_unit_type text NOT NULL DEFAULT 'ministry',
  ADD COLUMN IF NOT EXISTS to_school_id uuid REFERENCES schools(id) ON DELETE CASCADE;

ALTER TABLE ministry_transfers ALTER COLUMN to_ministry_id DROP NOT NULL;

ALTER TABLE ministry_transfers DROP CONSTRAINT IF EXISTS ministry_transfers_to_unit_check;
ALTER TABLE ministry_transfers ADD CONSTRAINT ministry_transfers_to_unit_check CHECK (
  (to_unit_type = 'ministry' AND to_ministry_id IS NOT NULL AND to_school_id IS NULL)
  OR (to_unit_type = 'school' AND to_school_id IS NOT NULL AND to_ministry_id IS NULL)
);

CREATE INDEX IF NOT EXISTS ministry_transfers_to_school_idx
  ON ministry_transfers (to_school_id, status) WHERE to_school_id IS NOT NULL;

-- RLS: o líder da escola de destino também enxerga/responde (o app usa o
-- client admin, mas a política fica coerente com a regra).
DROP POLICY IF EXISTS "ministry_transfers manage" ON ministry_transfers;
CREATE POLICY "ministry_transfers manage" ON ministry_transfers
  FOR ALL USING (
    is_superadmin()
    OR EXISTS (
      SELECT 1 FROM organization_users ou
      JOIN roles r ON r.id = ou.role_id
      WHERE ou.user_id = auth.uid()
        AND ou.organization_id = ministry_transfers.organization_id
        AND ou.active = true
        AND r.name = ANY (ARRAY['admin_base','lider_base','dh'])
    )
    OR user_supervises_organization(organization_id)
    OR requested_by = auth.uid()
    OR EXISTS (
      SELECT 1 FROM ministry_leaders ml
      WHERE ml.user_id = auth.uid()
        AND (ml.ministry_id = ministry_transfers.from_ministry_id
          OR ml.ministry_id = ministry_transfers.to_ministry_id)
    )
    OR EXISTS (
      SELECT 1 FROM school_leaders sl
      WHERE sl.user_id = auth.uid() AND sl.school_id = ministry_transfers.to_school_id
    )
  )
  WITH CHECK (
    is_superadmin()
    OR EXISTS (
      SELECT 1 FROM organization_users ou
      JOIN roles r ON r.id = ou.role_id
      WHERE ou.user_id = auth.uid()
        AND ou.organization_id = ministry_transfers.organization_id
        AND ou.active = true
        AND r.name = ANY (ARRAY['admin_base','lider_base','dh'])
    )
    OR user_supervises_organization(organization_id)
    OR requested_by = auth.uid()
    OR EXISTS (
      SELECT 1 FROM ministry_leaders ml
      WHERE ml.user_id = auth.uid()
        AND (ml.ministry_id = ministry_transfers.from_ministry_id
          OR ml.ministry_id = ministry_transfers.to_ministry_id)
    )
    OR EXISTS (
      SELECT 1 FROM school_leaders sl
      WHERE sl.user_id = auth.uid() AND sl.school_id = ministry_transfers.to_school_id
    )
  );
