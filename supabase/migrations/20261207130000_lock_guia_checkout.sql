-- Trava "guia válida no check-out" passa a ser desligável em Cadastros > Trava.
create or replace function appointments_authorization_guard() returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  auth_row authorizations%rowtype;
  v_role text;
  v_units int;
begin
  if new.status = 'realizada' and new.is_provisional = false
     and (
       TG_OP = 'INSERT'
       or old.status <> 'realizada'
       or old.is_provisional <> new.is_provisional
     ) then

  begin
    select at.aba_role, at.sessions_consumed into v_role, v_units
    from appointment_types at where at.id = new.appointment_type_id;

    if coalesce(v_role, '') = 'treino' then
      perform aba_training_consume_pool(
        new.id, new.patient_id, (new.starts_at at time zone 'America/Sao_Paulo')::date, coalesce(v_units, 3)
      );
      return new;
    end if;

    if new.authorization_id is null then
      raise exception 'sessão realizada exige authorization_id (a menos que is_provisional)';
    end if;
    select * into auth_row from authorizations where id = new.authorization_id for update;
    if not found then
      raise exception 'autorização % não encontrada', new.authorization_id;
    end if;
    if auth_row.status <> 'ativa' then
      raise exception 'autorização % não está ativa (status=%)', new.authorization_id, auth_row.status;
    end if;
    if new.starts_at::date < auth_row.valid_from or new.starts_at::date > auth_row.valid_to then
      raise exception 'sessão fora da vigência da autorização %', new.authorization_id;
    end if;
    if auth_row.sessions_used >= auth_row.sessions_authorized then
      raise exception 'autorização % sem sessões restantes', new.authorization_id;
    end if;
    update authorizations set sessions_used = sessions_used + 1 where id = new.authorization_id;
  exception when raise_exception then
    -- Trava desligada: fecha como provisória, sem consumir guia e sem faturar.
    if patient_lock_on(new.patient_id, 'guia_checkout') then
      raise;
    end if;
    new.is_provisional := true;
    new.authorization_id := null;
  end;
  end if;
  return new;
end;
$$;
