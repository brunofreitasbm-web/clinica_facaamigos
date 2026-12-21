-- supabase/migrations/20261221020000_family_broadcasts_trilha.sql
-- Trilha de boas-vindas do Mural da Família (pedido do dono do projeto, 21/12/2026):
-- posts numerados (01, 02, 03...) que cada criança recebe na ordem, contando a
-- partir do primeiro acesso da família, e não por data. Assim quem entra depois
-- vê a trilha inteira, e as enquetes da trilha vão somando votos com o tempo.
--
-- Regras:
-- - Item da trilha = family_broadcasts com track_position preenchido. status
--   'agendada' = ativo, 'pausada' = fora da trilha (é pulado). Nunca vira 'publicada':
--   published_at guarda a primeira entrega.
-- - Por criança (o mural é da criança): o 1º item sai na primeira rodada depois do
--   aceite do termo (lgpd_consent_at) do primeiro responsável; cada item seguinte
--   sai quando passaram track_gap_days dias (data de Belém) do item anterior da trilha.
--   No máximo um item por criança por rodada.
-- - Responsáveis elegíveis: family_broadcast_eligible(), usada pela trilha e pelo
--   calendário geral, que passa a ignorar os itens da trilha.

alter table family_broadcasts add column track_position integer check (track_position > 0);
alter table family_broadcasts add column track_gap_days integer check (track_gap_days between 0 and 60);
create unique index family_broadcasts_track_position_uq
  on family_broadcasts (clinic_id, track_position) where track_position is not null;

-- Um post por criança e por campanha (o calendário geral e a trilha já fazem assim).
create unique index feed_posts_patient_broadcast_uq
  on feed_posts (patient_id, broadcast_id) where broadcast_id is not null;

-- Responsáveis que recebem publicações, cada um na criança de vínculo mais antigo.
-- Antes só valia paciente 'ativo'; em 21/12/2026, 15 dos 18 responsáveis com login
-- tinham a criança ainda em 'avaliacao' e ficavam sem nada. Agora vale toda criança
-- não arquivada (a trilha de boas-vindas é justamente para quem está chegando).
create function family_broadcast_eligible()
returns table (profile_id uuid, patient_id uuid, clinic_id uuid, consent_at timestamptz)
language sql stable security definer set search_path = public as $$
  select distinct on (g.profile_id) g.profile_id, g.patient_id, p.clinic_id, g.lgpd_consent_at
  from guardians g
  join patients p on p.id = g.patient_id and p.status <> 'arquivado'
  join patient_access pa
    on pa.patient_id = g.patient_id and pa.profile_id = g.profile_id
   and pa.access_type = 'responsavel' and pa.revoked_at is null
  where g.profile_id is not null and g.portal_enabled and g.lgpd_consent_at is not null
  order by g.profile_id, pa.granted_at, g.patient_id
$$;
revoke all on function family_broadcast_eligible() from public;
grant execute on function family_broadcast_eligible() to service_role;

-- Calendário geral: igual ao original, mas sem os itens da trilha.
create or replace function publish_due_family_broadcasts() returns integer
language plpgsql security definer set search_path = public as $$
declare
  b record;
  v_author uuid;
  v_inserted integer;
  v_total integer := 0;
begin
  for b in
    select * from family_broadcasts
    where status = 'agendada' and scheduled_for <= now() and track_position is null
    order by scheduled_for
    for update skip locked
  loop
    select family_broadcast_author_id into v_author from clinics where id = b.clinic_id;
    if v_author is null then
      continue;
    end if;

    with todo as (
      select e.profile_id, e.patient_id from family_broadcast_eligible() e
      where e.clinic_id = b.clinic_id
        and not exists (
          select 1 from family_broadcast_deliveries d
          where d.broadcast_id = b.id and d.profile_id = e.profile_id
        )
    ),
    new_posts as (
      insert into feed_posts (patient_id, author_id, body, broadcast_id, poll_options)
      select distinct t.patient_id, v_author, replace(b.body, '{{responsavel}}', 'família'), b.id, b.poll_options
      from todo t
      on conflict do nothing
      returning id, patient_id
    ),
    ins as (
      insert into family_broadcast_deliveries (broadcast_id, profile_id, patient_id, feed_post_id)
      select b.id, t.profile_id, t.patient_id, np.id
      from todo t join new_posts np on np.patient_id = t.patient_id
      on conflict do nothing
      returning 1
    )
    select count(*) into v_inserted from ins;

    update family_broadcasts set status = 'publicada', published_at = now() where id = b.id;
    v_total := v_total + v_inserted;
  end loop;

  return v_total;
end;
$$;

-- Trilha: entrega o próximo item devido de cada criança. Devolve quantas entregas
-- (responsáveis) foram criadas. Repetir a chamada não duplica nada.
create function publish_due_family_track() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_post uuid;
  v_inserted integer;
  v_total integer := 0;
  v_today date := (now() at time zone 'America/Belem')::date;
begin
  -- Uma rodada por vez (cron e "Publicar agora" ao mesmo tempo).
  if not pg_try_advisory_xact_lock(hashtext('publish_due_family_track')) then
    return 0;
  end if;

  for r in
    with kids as (
      select e.patient_id, e.clinic_id, min(e.consent_at) as started_at
      from family_broadcast_eligible() e
      group by e.patient_id, e.clinic_id
    ),
    last_post as (
      select fp.patient_id, max(fp.created_at) as last_at
      from feed_posts fp
      join family_broadcasts b on b.id = fp.broadcast_id and b.track_position is not null
      where fp.patient_id in (select patient_id from kids)
      group by fp.patient_id
    ),
    nxt as (
      select k.patient_id, k.clinic_id, lp.last_at,
        (select b.id from family_broadcasts b
          where b.clinic_id = k.clinic_id and b.track_position is not null and b.status = 'agendada'
            and b.scheduled_for <= now()
            and not exists (select 1 from feed_posts fp where fp.patient_id = k.patient_id and fp.broadcast_id = b.id)
          order by b.track_position
          limit 1) as broadcast_id
      from kids k
      left join last_post lp on lp.patient_id = k.patient_id
    )
    select n.patient_id, b.id as broadcast_id, b.body, b.poll_options, c.family_broadcast_author_id as author_id
    from nxt n
    join family_broadcasts b on b.id = n.broadcast_id
    join clinics c on c.id = n.clinic_id and c.family_broadcast_author_id is not null
    where n.last_at is null
       or v_today >= (n.last_at at time zone 'America/Belem')::date + coalesce(b.track_gap_days, 3)
  loop
    v_post := null;
    insert into feed_posts (patient_id, author_id, body, broadcast_id, poll_options)
    values (r.patient_id, r.author_id, replace(r.body, '{{responsavel}}', 'família'), r.broadcast_id, r.poll_options)
    on conflict do nothing
    returning id into v_post;
    if v_post is null then
      continue;
    end if;

    with ins as (
      insert into family_broadcast_deliveries (broadcast_id, profile_id, patient_id, feed_post_id)
      select r.broadcast_id, e.profile_id, e.patient_id, v_post
      from family_broadcast_eligible() e
      where e.patient_id = r.patient_id
      on conflict do nothing
      returning 1
    )
    select count(*) into v_inserted from ins;

    update family_broadcasts set published_at = coalesce(published_at, now()) where id = r.broadcast_id;
    v_total := v_total + v_inserted;
  end loop;

  return v_total;
end;
$$;
revoke all on function publish_due_family_track() from public;
grant execute on function publish_due_family_track() to service_role;

-- Prazo de 14 dias da enquete conta da entrega de cada família (na trilha, cada
-- uma recebe num dia). No calendário geral a entrega sai junto com a publicação.
create or replace function vote_family_poll(p_broadcast uuid, p_option integer) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_options text[];
  v_delivered timestamptz;
begin
  if auth.uid() is null then
    raise exception 'sessão expirada';
  end if;
  select b.poll_options, d.created_at into v_options, v_delivered
  from family_broadcasts b
  join family_broadcast_deliveries d on d.broadcast_id = b.id and d.profile_id = auth.uid()
  where b.id = p_broadcast;
  if v_options is null then
    raise exception 'enquete não encontrada';
  end if;
  if p_option < 0 or p_option >= array_length(v_options, 1) then
    raise exception 'opção inválida';
  end if;
  if now() > v_delivered + interval '14 days' then
    raise exception 'enquete encerrada';
  end if;
  insert into family_poll_votes (broadcast_id, profile_id, option_index)
  values (p_broadcast, auth.uid(), p_option)
  on conflict (broadcast_id, profile_id) do update set option_index = excluded.option_index, voted_at = now();
end;
$$;

-- Só o cron (service_role) chama os publicadores.
revoke execute on function family_broadcast_eligible() from anon, authenticated;
revoke execute on function publish_due_family_track() from anon, authenticated;
revoke execute on function publish_due_family_broadcasts() from anon, authenticated;
