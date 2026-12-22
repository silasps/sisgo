-- Telefone/WhatsApp de contato da escola ou evento (opcional), mostrado junto
-- do e-mail de contato onde o formulário manda "falar com a organização".
alter table schools
  add column if not exists contact_phone text;
