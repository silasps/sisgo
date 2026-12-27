-- Troca de quem responde a recomendação (pastor/amigo).
-- previous_tokens: links trocados, para avisar quem abrir um deles.
-- previous_answers: respostas substituídas, com a conferência do DH, para
-- nenhuma recomendação se perder. Fica aqui, e não em
-- staff_applications.form_data, porque o candidato carrega o form_data.
alter table public.reference_forms
  add column if not exists previous_tokens text[] not null default '{}',
  add column if not exists previous_answers jsonb not null default '[]'::jsonb;
