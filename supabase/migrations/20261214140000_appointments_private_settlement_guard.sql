-- Só supervisão/gestão (ou o servidor, sem auth.uid) altera a baixa de sessão particular.
-- Terapeuta e recepção têm UPDATE em appointments pela RLS; sem este guard poderiam gravar a baixa direto.
create or replace function public.appointments_private_settlement_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if (new.private_settled_at is distinct from old.private_settled_at
      or new.private_settled_by is distinct from old.private_settled_by)
     and auth.uid() is not null
     and coalesce(app_current_role(), '') not in ('supervisor', 'gestor') then
    raise exception 'sem permissão para dar baixa em sessão particular';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_appointments_private_settlement_guard on public.appointments;
create trigger trg_appointments_private_settlement_guard
  before update on public.appointments
  for each row execute function public.appointments_private_settlement_guard();
