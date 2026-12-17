-- Deliberação de 17/12/2026: na anamnese, o terapeuta avaliador marca se a
-- avaliação em ambiente naturalístico é cabível para a criança. Só crianças
-- marcadas aparecem para a Supervisão agendar em /supervisao/playground.
--
-- Guarda quem marcou e quando (auditoria). Nenhum registro existente é
-- alterado: crianças antigas ficam sem marcação até o avaliador marcar.

alter table patients
  add column if not exists naturalistic_eligible_at timestamptz,
  add column if not exists naturalistic_eligible_by uuid references profiles(id) on delete set null;

comment on column patients.naturalistic_eligible_at is
  'Quando o terapeuta avaliador marcou, na anamnese, que a avaliação em ambiente naturalístico é cabível. Nulo = não liberada para agendamento.';
comment on column patients.naturalistic_eligible_by is
  'Quem marcou a avaliação em ambiente naturalístico como cabível.';

-- A lista de agendamento da Supervisão filtra por este campo.
create index if not exists idx_patients_naturalistic_eligible_at
  on patients (clinic_id, naturalistic_eligible_at)
  where naturalistic_eligible_at is not null;
