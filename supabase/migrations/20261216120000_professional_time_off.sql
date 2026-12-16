-- Bloqueio de agenda por data ou período (supervisão/gestão).
-- Terapeuta específico (profile_id) ou todos os terapeutas (profile_id nulo),
-- de start_date a end_date, o dia inteiro (horas nulas) ou só numa janela de
-- horário. O bot de 1ª avaliação e a alocação manual de avaliador tratam o
-- período como horário ocupado (lib/professional-time-off-pure.ts).
-- Não mexe em agendamentos já existentes.

create table professional_time_off (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  profile_id uuid references profiles(id) on delete cascade,
  start_date date not null,
  end_date date not null,
  start_time time,
  end_time time,
  reason text not null check (length(btrim(reason)) > 0),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  check ((start_time is null) = (end_time is null)),
  check (end_time is null or end_time > start_time)
);

create index idx_professional_time_off_clinic_dates
  on professional_time_off (clinic_id, end_date, start_date);

alter table professional_time_off enable row level security;

-- Motivo pode ser sensível (ex.: licença): só supervisão/gestão e o próprio terapeuta leem.
create policy professional_time_off_read on professional_time_off for select
  using (clinic_id = (select current_clinic_id())
         and ((select app_current_role()) = any (array['supervisor','gestor'])
              or profile_id = (select auth.uid())));
create policy professional_time_off_manage_ins on professional_time_off for insert
  with check (clinic_id = (select current_clinic_id())
              and (select app_current_role()) = any (array['supervisor','gestor']));
create policy professional_time_off_manage_upd on professional_time_off for update
  using (clinic_id = (select current_clinic_id())
         and (select app_current_role()) = any (array['supervisor','gestor']))
  with check (clinic_id = (select current_clinic_id())
              and (select app_current_role()) = any (array['supervisor','gestor']));
create policy professional_time_off_manage_del on professional_time_off for delete
  using (clinic_id = (select current_clinic_id())
         and (select app_current_role()) = any (array['supervisor','gestor']));
