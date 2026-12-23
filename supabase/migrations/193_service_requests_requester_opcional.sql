-- Avisos automáticos para um departamento, sem alguém logado pedindo — ex.:
-- quem tinha inscrição própria com hospedagem foi vinculado à família pelo
-- formulário público do evento e a hospitalidade precisa ajustar o quarto
-- (request_type 'mudanca_hospedagem', ver src/lib/events/lodgingAlerts.ts).
-- A leitura continua pelas políticas existentes (gestão e o departamento).
alter table service_requests alter column requester_id drop not null;
