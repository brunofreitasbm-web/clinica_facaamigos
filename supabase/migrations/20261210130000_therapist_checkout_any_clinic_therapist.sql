-- Check-out do terapeuta sem trava de dono (ex.: substituição). Em vez de
-- usar o admin client no app, a regra fica aqui: só terapeuta/supervisor/gestor
-- da mesma clínica, só sessão ainda sem check-out, e grava quem encerrou.
alter table appointments add column if not exists checkout_by uuid references auth.users(id);

create or replace function therapist_checkout(p_appointment_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if app_current_role() not in ('terapeuta', 'supervisor', 'gestor') then
    raise exception 'sem permissão para encerrar sessão';
  end if;

  update appointments a
     set checkout_at = now(), status = 'realizada', checkout_by = auth.uid()
   where a.id = p_appointment_id
     and a.checkout_at is null
     and a.status in ('agendada', 'confirmada')
     and exists (select 1 from patients pt
                  where pt.id = a.patient_id and pt.clinic_id = current_clinic_id());

  if not found then
    raise exception 'sessão não encontrada ou já encerrada';
  end if;
end;
$$;

revoke all on function therapist_checkout(uuid) from public, anon;
grant execute on function therapist_checkout(uuid) to authenticated;
