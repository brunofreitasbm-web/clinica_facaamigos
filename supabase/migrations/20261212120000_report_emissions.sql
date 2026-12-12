-- Log de emissão de relatórios (quem emitiu e com qual função, na época).
create table report_emissions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null default current_clinic_id(),
  patient_id uuid not null references patients(id),
  document_id uuid references documents(id) on delete set null,
  kind text not null default 'relatorio_playground',
  issued_by uuid not null references profiles(id),
  issued_by_name text not null,
  issued_by_role text not null,
  issued_at timestamptz not null default now()
);
create index idx_report_emissions_patient on report_emissions (patient_id, issued_at desc);
alter table report_emissions enable row level security;

create policy report_emissions_read on report_emissions for select
  using (clinic_id = (select current_clinic_id()) and (select app_current_role()) in ('gestor','supervisor'));
create policy report_emissions_insert on report_emissions for insert
  with check (issued_by = (select auth.uid()) and clinic_id = (select current_clinic_id()));
