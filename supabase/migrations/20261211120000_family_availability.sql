-- Disponibilidade da família (dias e turnos), colhida pelo terapeuta avaliador
-- na reunião de devolutiva. Alimenta o rascunho do PTS e fica travada lá até
-- a supervisão destravar (com motivo).
create table family_availability (
  patient_id uuid primary key references patients(id) on delete cascade,
  clinic_id uuid not null references clinics(id),
  days text[] not null,
  shifts text[] not null,
  collected_by uuid not null references profiles(id),
  collected_at timestamptz not null default now(),
  meeting_id uuid references meetings(id),
  unlocked_by uuid references profiles(id),
  unlocked_at timestamptz,
  unlock_reason text,
  constraint family_availability_days_ck check (
    cardinality(days) >= 1 and days <@ array['SEG','TER','QUA','QUI','SEX','SAB']
  ),
  constraint family_availability_shifts_ck check (
    cardinality(shifts) >= 1 and shifts <@ array['MANHA','TARDE','NOITE']
  )
);

alter table family_availability enable row level security;

-- Leitura: supervisão e gestão da clínica (o PTS lê com a sessão de quem monta).
-- Escrita só pelas Server Actions (service role), por isso sem policy de escrita.
create policy family_availability_read on family_availability for select
  using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'));
