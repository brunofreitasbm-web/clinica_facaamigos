-- Cartão "Como foi a sessão hoje" (resumo acolhedor em linguagem de pais, separado de session_notes).

create table if not exists family_session_summaries (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references appointments(id) on delete cascade,
  patient_id uuid not null references patients(id) on delete cascade,
  therapist_id uuid not null references profiles(id),
  mood text not null check (mood in ('alegre', 'concentrado', 'sensivel')),
  engagement text not null check (engagement in ('alto', 'moderado', 'sensivel')),
  highlight text not null check (char_length(trim(highlight)) between 3 and 240),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_family_session_summaries_patient
  on family_session_summaries (patient_id, created_at desc);

alter table family_session_summaries enable row level security;

create policy family_session_summaries_read on family_session_summaries for select
  using (
    exists (
      select 1 from patients p
      where p.id = family_session_summaries.patient_id
        and p.clinic_id = (select current_clinic_id())
    )
    and (
      (select app_current_role()) in ('gestor', 'supervisor', 'recepcao', 'terapeuta')
      or (select has_patient_access(family_session_summaries.patient_id, array['responsavel']))
    )
  );

create policy family_session_summaries_insert on family_session_summaries for insert
  with check (
    therapist_id = auth.uid()
    and (select app_current_role()) in ('terapeuta', 'supervisor', 'gestor')
    and exists (
      select 1 from appointments a
      join patients p on p.id = a.patient_id
      where a.id = family_session_summaries.appointment_id
        and a.patient_id = family_session_summaries.patient_id
        and p.clinic_id = (select current_clinic_id())
    )
  );

create policy family_session_summaries_update on family_session_summaries for update
  using (
    (select app_current_role()) in ('terapeuta', 'supervisor', 'gestor')
    and exists (
      select 1 from patients p
      where p.id = family_session_summaries.patient_id
        and p.clinic_id = (select current_clinic_id())
    )
  )
  with check (
    therapist_id = auth.uid()
    and (select app_current_role()) in ('terapeuta', 'supervisor', 'gestor')
  );
