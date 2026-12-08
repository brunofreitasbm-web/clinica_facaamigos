-- Protocolo "Meus Progressos":
-- 1) Coluna `protocols.active` para ativar/desativar protocolos (ex.: desativar VB-MAPP
--    quando a clínica decidir migrar, preservando histórico e trocando o Playground).
-- 2) Amplia `playground_series.level` para 0..5 (VB-MAPP usa 1..3; Meus Progressos usa
--    0 = Completo / 5 áreas, 1..5 = Grande Área específica).
-- 3) Tabela `reinforcer_assessments` para o Checklist de Reforçadores com RLS clínico.

alter table protocols
  add column if not exists active boolean not null default true;

comment on column protocols.active is
  'true = protocolo ativo para novas aplicações e exibição no prontuário; false = desativado (histórico preservado).';

create index if not exists protocols_clinic_active_idx
  on protocols (clinic_id, active);

alter table playground_series
  drop constraint if exists playground_series_level_check;

alter table playground_series
  add constraint playground_series_level_check
  check (level between 0 and 5);

create table if not exists reinforcer_assessments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  patient_id uuid not null references patients(id),
  assessed_by uuid not null references profiles(id),
  assessed_at timestamptz not null default now(),
  items jsonb not null default '[]'::jsonb,
  notes text
);

comment on table reinforcer_assessments is
  'Avaliação estruturada de reforçadores (Checklist de Reforçadores) por paciente, com pontuação por reação e hierarquia de reforçadores/aversivos.';

create index if not exists reinforcer_assessments_patient_assessed_idx
  on reinforcer_assessments (patient_id, assessed_at desc);

create index if not exists reinforcer_assessments_clinic_idx
  on reinforcer_assessments (clinic_id);

create index if not exists reinforcer_assessments_assessed_by_idx
  on reinforcer_assessments (assessed_by);

alter table reinforcer_assessments enable row level security;

create policy reinforcer_assessments_read on reinforcer_assessments for select
  using (
    (
      (select app_current_role()) in ('gestor', 'supervisor')
      or ((select app_current_role()) = 'terapeuta' and has_patient_access(patient_id, array['terapeuta']))
    )
    and clinic_id = (select current_clinic_id())
  );

create policy reinforcer_assessments_write on reinforcer_assessments for insert
  with check (
    (
      (select app_current_role()) in ('gestor', 'supervisor')
      or ((select app_current_role()) = 'terapeuta' and has_patient_access(patient_id, array['terapeuta']))
    )
    and clinic_id = (select current_clinic_id())
  );
