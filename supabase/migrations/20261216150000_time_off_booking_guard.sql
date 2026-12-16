-- Reserva atômica do bot: rejeita horário dentro de um bloqueio da supervisão
-- (professional_time_off) criado depois da oferta. Mesma função de
-- 20261214120000, só com a checagem nova.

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

  -- Bloqueio da supervisão (professional_time_off) criado depois da oferta ser enviada:
  -- trata como horário tomado, o bot recalcula e reenvia a lista.
  if exists (
    select 1
    from professional_time_off t
    join patients pt on pt.id = v_offer.patient_id and pt.clinic_id = t.clinic_id
    where (t.profile_id is null or t.profile_id = p_therapist_id)
      and (p_starts_at at time zone 'America/Sao_Paulo')::date between t.start_date and t.end_date
      and (t.start_time is null
           or ((p_starts_at at time zone 'America/Sao_Paulo')::time < t.end_time
               and (p_ends_at at time zone 'America/Sao_Paulo')::time > t.start_time))
  ) then
    return jsonb_build_object('success', false, 'conflict', true,
      'error', 'Esse horário não está mais disponível.');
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
