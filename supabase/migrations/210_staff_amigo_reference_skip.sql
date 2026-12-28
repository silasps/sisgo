-- Pular a recomendação do amigo com justificativa, como já existe para a do
-- pastor (migration 094). Caso comum: formulário enviado antes de a
-- instituição tornar o amigo obrigatório.
-- skipped_by guarda o usuário sem FK (ver CLAUDE.md, segunda FK).
alter table public.staff_applications
  add column if not exists amigo_reference_skip_reason text,
  add column if not exists amigo_reference_skipped_by uuid,
  add column if not exists amigo_reference_skipped_at timestamptz;
