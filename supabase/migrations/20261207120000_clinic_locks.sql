-- Travas entre operadores que o gestor liga/desliga em Cadastros > Trava.
-- Guarda só as DESLIGADAS: clínica sem nada na lista continua com tudo travado.
-- Chaves: lib/locks.ts. Escrita restrita ao gestor pela policy clinics_update_by_gestor.
alter table clinics add column disabled_locks text[] not null default '{}';

-- Chegada preenchida pelo sistema (trava de check-in desligada), não pela Recepção.
alter table appointments add column checkin_auto boolean not null default false;

-- security definer: o terapeuta não lê necessariamente o paciente pela RLS.
create function patient_lock_on(p_patient_id uuid, p_key text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select not exists (
    select 1 from patients p join clinics c on c.id = p.clinic_id
    where p.id = p_patient_id and p_key = any (c.disabled_locks)
  );
$$;

revoke execute on function patient_lock_on(uuid, text) from public, anon;
grant execute on function patient_lock_on(uuid, text) to authenticated, service_role;

create or replace function appointments_checkin_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_closing boolean := new.status = 'realizada' and (TG_OP = 'INSERT' or old.status <> 'realizada');
  v_starting boolean := new.attendance_started_at is not null
    and (TG_OP = 'INSERT' or old.attendance_started_at is null);
begin
  if new.checkin_at is null and (v_closing or v_starting) then
    if not patient_lock_on(new.patient_id, 'checkin_recepcao') then
      new.checkin_at := coalesce(new.attendance_started_at, now());
      new.checkin_auto := true;
    elsif v_closing then
      raise exception 'sessão realizada exige checkin_at (chegada do paciente não registrada)';
    end if;
  end if;
  return new;
end;
$$;

create or replace function appointments_availability_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  dow int;
  t_start time;
  t_end time;
begin
  if new.status in ('cancelada_familia','cancelada_terapeuta','cancelada_clinica','remarcada') then
    return new;
  end if;

  if TG_OP = 'UPDATE'
     and new.starts_at = old.starts_at
     and new.ends_at = old.ends_at
     and new.therapist_id = old.therapist_id then
    return new;
  end if;

  if not patient_lock_on(new.patient_id, 'disponibilidade_terapeuta') then
    return new;
  end if;

  -- Terapeuta sem nenhuma janela cadastrada = disponibilidade não configurada.
  if not exists (
    select 1 from professional_availability pa
    where pa.profile_id = new.therapist_id and pa.active
  ) then
    return new;
  end if;

  dow := extract(dow from (new.starts_at at time zone 'America/Sao_Paulo'))::int;
  t_start := (new.starts_at at time zone 'America/Sao_Paulo')::time;
  t_end := (new.ends_at at time zone 'America/Sao_Paulo')::time;

  if not exists (
    select 1 from professional_availability pa
    where pa.profile_id = new.therapist_id
      and pa.active
      and pa.day_of_week = dow
      and pa.start_time <= t_start
      and pa.end_time >= t_end
  ) then
    raise exception 'terapeuta fora da janela de disponibilidade cadastrada';
  end if;

  return new;
end;
$$;

create or replace function appointments_clinic_hours_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_clinic uuid;
  v_reason text;
begin
  if new.status in ('cancelada_familia','cancelada_terapeuta','cancelada_clinica','remarcada') then
    return new;
  end if;

  if TG_OP = 'UPDATE'
     and new.starts_at = old.starts_at
     and new.ends_at = old.ends_at then
    return new;
  end if;

  if not patient_lock_on(new.patient_id, 'expediente_feriado') then
    return new;
  end if;

  select pt.clinic_id into v_clinic from patients pt where pt.id = new.patient_id;
  if v_clinic is null then
    return new;
  end if;

  v_reason := clinic_closed_reason(v_clinic, new.starts_at, new.ends_at);
  if v_reason is not null then
    raise exception '%', v_reason using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create or replace function public.auto_resolve_appointments()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  attendance_grace_minutes constant int := 20;
  r record;
begin
  -- 1) Check-in feito, horário de término passado, sem check-out -> 'realizada'.
  -- Avaliação fica de fora: o check-out é manual (terapeuta).
  for r in
    select id, is_provisional
    from appointments
    where status in ('agendada', 'confirmada')
      and checkin_at is not null
      and checkout_at is null
      and ends_at <= now()
      and is_evaluation is not true
  loop
    begin
      update appointments
      set checkout_at = ends_at,
          status = 'realizada',
          is_provisional = r.is_provisional,
          auto_marked = true
      where id = r.id;
    exception when others then
      raise warning 'auto_resolve_appointments: check-out automático falhou para appointment %: %', r.id, sqlerrm;
    end;
  end loop;

  -- 2) Sem check-in decorrida a tolerância -> falta, exceto com chegada por QR
  -- em aberto. Avaliação fica de fora: a Recepção decide, a criança pode só estar atrasada.
  update appointments a
  set status = 'falta_familia',
      cancelled_at = now(),
      cancel_reason = null,
      cancelled_by = null,
      auto_marked = true
  where a.status in ('agendada', 'confirmada')
    and a.checkin_at is null
    and a.is_evaluation is not true
    and patient_lock_on(a.patient_id, 'falta_automatica')
    and a.starts_at <= now() - (attendance_grace_minutes || ' minutes')::interval
    and not exists (
      select 1 from checkin_requests cr
      where cr.status = 'aguardando'
        and (cr.appointment_id = a.id or a.id = any(cr.candidate_appointment_ids))
    );
end;
$function$;
