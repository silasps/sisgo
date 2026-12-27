-- Conferência do DH nas recomendações do pastor e do amigo (candidatura de
-- obreiro): a etapa só conclui quando o DH dá o OK na resposta, com espaço
-- para uma consideração opcional. Gerar um link novo (nova resposta) limpa a
-- conferência — ver lib/staff/referenceForms.ts.

alter table public.reference_forms
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists review_notes text;

comment on column public.reference_forms.reviewed_at is 'Quando o DH conferiu a resposta (nulo = falta conferir).';
comment on column public.reference_forms.review_notes is 'Consideração do DH sobre a resposta (opcional).';
