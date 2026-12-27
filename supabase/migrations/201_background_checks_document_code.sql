-- Número da certidão anexada (ex.: o "N° 238595812026" do atestado da PF).
--
-- Para validar no site da PF é preciso digitar esse número, que está dentro
-- do PDF (o nome do arquivo nem sempre traz). Ele é lido do texto do PDF
-- quando a certidão é anexada (pelo DH ou pela pessoa no formulário) e fica
-- na tela para copiar. Foto ou PDF escaneado não têm texto: aí o DH digita.
alter table background_checks
  add column if not exists document_code text;
