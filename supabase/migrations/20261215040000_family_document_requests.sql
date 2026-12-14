-- Fase 3 do Portal da Família: solicitações de declarações e relatórios feitas pela família.

create table if not exists family_document_requests (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  patient_id uuid not null references patients(id) on delete cascade,
  guardian_id uuid not null references guardians(id) on delete cascade,
  request_type text not null check (
    request_type in ('declaracao_comparecimento', 'relatorio_escola', 'relatorio_convenio', 'outro')
  ),
  note text,
  status text not null default 'solicitado' check (
    status in ('solicitado', 'em_preparo', 'disponivel', 'recusado')
  ),
  document_id uuid references documents(id) on delete set null,
  staff_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_family_document_requests_clinic_status
  on family_document_requests (clinic_id, status, created_at desc);

create index if not exists idx_family_document_requests_patient
  on family_document_requests (patient_id, created_at desc);

alter table family_document_requests enable row level security;

create policy family_document_requests_read on family_document_requests for select
  using (
    clinic_id = (select current_clinic_id())
    and (
      (select app_current_role()) in ('gestor','supervisor','recepcao')
      or (select has_patient_access(family_document_requests.patient_id, array['responsavel']))
    )
  );

create policy family_document_requests_guardian_insert on family_document_requests for insert
  with check (
    status = 'solicitado'
    and document_id is null
    and exists (
      select 1 from guardians g
      join patients p on p.id = g.patient_id
      where g.id = family_document_requests.guardian_id
        and g.patient_id = family_document_requests.patient_id
        and p.clinic_id = family_document_requests.clinic_id
        and g.profile_id = auth.uid()
    )
  );

create policy family_document_requests_staff_update on family_document_requests for update
  using (
    clinic_id = (select current_clinic_id())
    and (select app_current_role()) in ('gestor','supervisor','recepcao')
  )
  with check (
    clinic_id = (select current_clinic_id())
    and (select app_current_role()) in ('gestor','supervisor','recepcao')
  );
