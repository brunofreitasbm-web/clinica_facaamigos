-- Conclusão unificada de avaliações pelo avaliador + oferta automática de
-- agendamento de devolutiva via WhatsApp (2 opções a partir de D+6) +
-- consumo não-bloqueante de 1 sessão de Psicologia no check-out da devolutiva.

-- 1. Marcação de término das avaliações por paciente (ambiente naturalístico ou clínica).
alter table patients
  add column if not exists evaluations_completed_at timestamptz,
  add column if not exists evaluations_completed_by uuid references profiles(id) on delete set null;

create index if not exists idx_patients_evaluations_completed_at
  on patients (clinic_id, evaluations_completed_at)
  where evaluations_completed_at is not null;

-- 2. Generalização de evaluation_offers para suportar oferta de devolutiva.
alter table evaluation_offers
  add column if not exists offer_kind text not null default 'avaliacao'
    check (offer_kind in ('avaliacao', 'devolutiva')),
  add column if not exists min_offer_date date;

drop index if exists evaluation_offers_one_active_per_patient;
create unique index evaluation_offers_one_active_per_patient
  on evaluation_offers (patient_id, offer_kind)
  where status in ('aguardando_interesse', 'aguardando_escolha', 'aguardando_supervisor');

-- Avaliadores também podem consultar ofertas (ex.: ver status de devolutiva dos seus pacientes).
drop policy if exists evaluation_offers_read on evaluation_offers;
create policy evaluation_offers_read on evaluation_offers for select
  using (
    clinic_id = (select current_clinic_id())
    and (
      (select app_current_role()) = any (array['gestor','supervisor','recepcao'])
      or exists (
        select 1 from profiles p
        where p.id = auth.uid()
          and p.role = 'terapeuta'
          and p.is_evaluator = true
      )
    )
  );

-- 3. Reserva atômica: suporta offer_kind = 'avaliacao' (1ª avaliação) e 'devolutiva' (is_patient_feedback).
create or replace function book_evaluation_offer_slot_atomic(
  p_offer_id uuid,
  p_therapist_id uuid,
  p_room_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_discipline text default 'Avaliação Multifuncional'
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_offer record;
  v_conflict_count integer;
  v_appointment_id uuid;
  v_is_devolutiva boolean;
  v_discipline text;
begin
  select * into v_offer from evaluation_offers where id = p_offer_id for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Oferta não encontrada.');
  end if;

  if v_offer.status = 'aguardando_supervisor' then
    return jsonb_build_object('success', false, 'error', 'Este horário já foi escolhido e aguarda a confirmação da clínica.');
  end if;

  if v_offer.status <> 'aguardando_escolha' then
    return jsonb_build_object('success', false, 'error', 'Esta oferta não está aguardando escolha de horário.');
  end if;

  v_is_devolutiva := coalesce(v_offer.offer_kind, 'avaliacao') = 'devolutiva';

  if v_is_devolutiva then
    if exists (
      select 1 from appointments
      where patient_id = v_offer.patient_id
        and is_patient_feedback
        and status in ('agendada', 'confirmada')
        and ends_at > now()
    ) then
      return jsonb_build_object('success', false, 'error', 'Esta criança já tem uma devolutiva agendada.');
    end if;
    v_discipline := 'devolutiva_paciente';
  else
    -- Criança já com 1ª avaliação futura ativa (ex.: agendada manualmente): não duplica.
    if exists (
      select 1 from appointments
      where patient_id = v_offer.patient_id
        and is_evaluation
        and status in ('agendada', 'confirmada')
        and ends_at > now()
    ) then
      return jsonb_build_object('success', false, 'error', 'Esta criança já tem uma 1ª avaliação agendada.');
    end if;
    v_discipline := p_discipline;
  end if;

  select count(*) into v_conflict_count
  from appointments
  where (therapist_id = p_therapist_id or room_id = p_room_id)
    and status not in ('cancelada_familia', 'cancelada_terapeuta', 'cancelada_clinica', 'remarcada')
    and tstzrange(starts_at, ends_at) && tstzrange(p_starts_at, p_ends_at);

  if v_conflict_count > 0 then
    return jsonb_build_object('success', false, 'conflict', true,
      'error', 'Esse horário acabou de ser reservado por outra família.');
  end if;

  begin
    insert into appointments (
      patient_id, therapist_id, room_id, discipline, starts_at, ends_at,
      modality, status, is_evaluation, is_patient_feedback, is_provisional
    ) values (
      v_offer.patient_id, p_therapist_id, p_room_id, v_discipline, p_starts_at, p_ends_at,
      'individual', 'agendada', not v_is_devolutiva, v_is_devolutiva, true
    ) returning id into v_appointment_id;
  exception
    when exclusion_violation then
      return jsonb_build_object('success', false, 'conflict', true,
        'error', 'Esse horário acabou de ser reservado por outra família.');
    when raise_exception then
      -- Guards do banco (disponibilidade do terapeuta, clínica fechada).
      return jsonb_build_object('success', false, 'conflict', true, 'error', sqlerrm);
  end;

  update evaluation_offers
  set status = 'aguardando_supervisor',
      appointment_id = v_appointment_id,
      chosen_at = now(),
      updated_at = now()
  where id = p_offer_id;

  return jsonb_build_object(
    'success', true,
    'appointment_id', v_appointment_id,
    'patient_id', v_offer.patient_id,
    'offer_kind', coalesce(v_offer.offer_kind, 'avaliacao'),
    'starts_at', p_starts_at,
    'ends_at', p_ends_at
  );
end;
$$;

-- 4. Confirmação da oferta na agenda: devolve offer_kind para disparar o template certo.
create or replace function confirm_evaluation_offer(p_offer_id uuid, p_confirmed_by uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_offer record;
  v_is_devolutiva boolean;
begin
  select * into v_offer from evaluation_offers where id = p_offer_id for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Oferta não encontrada.');
  end if;

  if v_offer.status <> 'aguardando_supervisor' then
    return jsonb_build_object('success', false, 'error', 'Esta oferta não está aguardando confirmação.');
  end if;

  v_is_devolutiva := coalesce(v_offer.offer_kind, 'avaliacao') = 'devolutiva';

  update appointments
  set status = 'confirmada',
      is_provisional = case when v_is_devolutiva then (authorization_id is null) else false end,
      confirmed_at = now(),
      confirmed_via = 'whatsapp_supervisor_ok'
  where id = v_offer.appointment_id
    and status not in ('cancelada_familia', 'cancelada_terapeuta', 'cancelada_clinica', 'remarcada');

  if not found then
    return jsonb_build_object('success', false, 'error', 'O agendamento desta oferta não está mais ativo.');
  end if;

  update evaluation_offers
  set status = 'confirmado', confirmed_at = now(), confirmed_by = p_confirmed_by, updated_at = now()
  where id = p_offer_id;

  return jsonb_build_object(
    'success', true,
    'patient_id', v_offer.patient_id,
    'appointment_id', v_offer.appointment_id,
    'offer_kind', coalesce(v_offer.offer_kind, 'avaliacao')
  );
end;
$$;

-- 5. Consumo não-bloqueante de 1 sessão de Psicologia no check-out da devolutiva.
create or replace function appointments_authorization_guard() returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  auth_row authorizations%rowtype;
  v_role text;
  v_units int;
  v_session_date date;
  v_psy_auth_id uuid;
begin
  -- Sessão de devolutiva: consome 1 sessão de Psicologia se existir guia ativa/vigente/com saldo,
  -- mas NUNCA bloqueia o check-out caso não exista guia autorizada.
  if new.is_patient_feedback = true
     and new.status = 'realizada'
     and (TG_OP = 'INSERT' or old.status <> 'realizada') then
    v_session_date := (new.starts_at at time zone 'America/Sao_Paulo')::date;

    if new.authorization_id is not null then
      select * into auth_row
      from authorizations
      where id = new.authorization_id
        and status = 'ativa'
        and v_session_date between valid_from and valid_to
        and sessions_used < sessions_authorized
      for update;
      if found then
        update authorizations set sessions_used = sessions_used + 1 where id = auth_row.id;
        new.is_provisional := false;
        return new;
      end if;
    end if;

    select a.id into v_psy_auth_id
    from authorizations a
    join patient_insurance pi on pi.id = a.patient_insurance_id
    where pi.patient_id = new.patient_id
      and a.status = 'ativa'
      and v_session_date between a.valid_from and a.valid_to
      and a.sessions_used < a.sessions_authorized
      and (
        exists (
          select 1 from appointment_types at
          where at.procedure_code is not null
            and at.procedure_code = a.procedure_code
            and (at.name ilike '%psicolog%' or at.name ilike '%psicoterap%')
        )
        or a.procedure_code ilike '%psico%'
      )
    order by a.valid_to asc, a.created_at asc
    limit 1
    for update of a;

    if v_psy_auth_id is not null then
      update authorizations set sessions_used = sessions_used + 1 where id = v_psy_auth_id;
      new.authorization_id := v_psy_auth_id;
      new.is_provisional := false;
    else
      new.authorization_id := null;
      new.is_provisional := true;
    end if;

    return new;
  end if;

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
