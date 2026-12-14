-- Fase 3 do Portal da Família: check-ins da família nas orientações/atividades para casa (Home Program).

create table if not exists family_guidance_checkins (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references appointments(id) on delete cascade,
  patient_id uuid not null references patients(id) on delete cascade,
  guardian_id uuid not null references guardians(id) on delete cascade,
  guidance_key text not null,
  note text,
  completed_at timestamptz not null default now(),
  unique (appointment_id, guardian_id, guidance_key)
);

create index if not exists idx_family_guidance_checkins_patient
  on family_guidance_checkins (patient_id, completed_at desc);

alter table family_guidance_checkins enable row level security;

create policy family_guidance_checkins_read on family_guidance_checkins for select
  using (
    exists (select 1 from patients p where p.id = family_guidance_checkins.patient_id and p.clinic_id = (select current_clinic_id()))
    and (
      (select app_current_role()) in ('gestor','supervisor','recepcao')
      or (select has_patient_access(family_guidance_checkins.patient_id, array['terapeuta','responsavel']))
    )
  );

create policy family_guidance_checkins_insert on family_guidance_checkins for insert
  with check (
    exists (
      select 1 from guardians g
      where g.id = family_guidance_checkins.guardian_id
        and g.patient_id = family_guidance_checkins.patient_id
        and g.profile_id = auth.uid()
    )
  );

create policy family_guidance_checkins_update on family_guidance_checkins for update
  using (
    exists (
      select 1 from guardians g
      where g.id = family_guidance_checkins.guardian_id
        and g.profile_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from guardians g
      where g.id = family_guidance_checkins.guardian_id
        and g.profile_id = auth.uid()
    )
  );

create policy family_guidance_checkins_delete on family_guidance_checkins for delete
  using (
    exists (
      select 1 from guardians g
      where g.id = family_guidance_checkins.guardian_id
        and g.profile_id = auth.uid()
    )
  );
