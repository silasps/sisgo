-- A 194 tirou a execução de public/anon/authenticated, mas não deu ao
-- service_role (cliente admin usado pela rota /api/uso/tela), então as
-- contagens não eram gravadas.
grant execute on function public.bump_screen_view(uuid, text, text) to service_role;
