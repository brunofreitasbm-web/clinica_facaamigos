-- Médico solicitante de cada paciente para o robô de autorização (portal Conecta/IASEP).
-- A recepção define uma vez no painel de Autorizações e todo pedido do robô já vem
-- com ele, inclusive o primeiro. Sem esta coluna o sistema continua funcionando
-- (o formulário volta a usar o médico do último pedido).
--
-- RLS: a coluna herda as políticas de `patients` (update da recepção/supervisor já existe).

alter table patients
  add column if not exists portal_robot_professional_id uuid
    references portal_robot_professionals(id) on delete set null;

create index if not exists patients_portal_robot_professional_idx
  on patients (portal_robot_professional_id)
  where portal_robot_professional_id is not null;
