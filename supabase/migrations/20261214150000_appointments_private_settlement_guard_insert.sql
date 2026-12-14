-- Fecha o INSERT (recepção cria appointments) e impede gravar a baixa em nome de outra pessoa.
create or replace function public.appointments_private_settlement_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  touched boolean;
begin
  if auth.uid() is null then
    return new;
  end if;
  touched := case
    when TG_OP = 'INSERT' then new.private_settled_at is not null or new.private_settled_by is not null
    else new.private_settled_at is distinct from old.private_settled_at
      or new.private_settled_by is distinct from old.private_settled_by
  end;
  if not touched then
    return new;
  end if;
  if coalesce(app_current_role(), '') not in ('supervisor', 'gestor') then
    raise exception 'sem permissão para dar baixa em sessão particular';
  end if;
  new.private_settled_by := case when new.private_settled_at is null then null else auth.uid() end;
  return new;
end;
$$;

drop trigger if exists trg_appointments_private_settlement_guard on public.appointments;
create trigger trg_appointments_private_settlement_guard
  before insert or update on public.appointments
  for each row execute function public.appointments_private_settlement_guard();
