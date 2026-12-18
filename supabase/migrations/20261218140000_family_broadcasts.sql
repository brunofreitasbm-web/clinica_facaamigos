-- supabase/migrations/20261218140000_family_broadcasts.sql
-- Publicações programadas no Mural da Família (docs/superpowers/specs/
-- 2026-12-18-programacao-mural-familia-design.md). O gestor cadastra uma
-- biblioteca de recados com data; publish_due_family_broadcasts() (chamada pela
-- rota /api/mural-familia/publicar, que também envia o e-mail de aviso) cria um
-- feed_posts por criança e uma entrega por responsável que já fez login.
-- "Fez login" = aceitou o termo LGPD (o portal bloqueia tudo até o aceite).

-- Autor dos posts programados: perfil dedicado por clínica ("Equipe FaçaAmigos"),
-- criado pelo app (lib/mural-author.ts). feed_posts.author_id é obrigatório.
alter table clinics add column family_broadcast_author_id uuid references profiles(id);

create table family_broadcasts (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  title text not null,                 -- nome interno, só o gestor vê
  body text not null,                  -- texto que a família lê; {{responsavel}} vira "família"
  scheduled_for timestamptz not null,
  status text not null default 'agendada' check (status in ('agendada', 'publicada', 'pausada')),
  created_by uuid not null references profiles(id),
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create index family_broadcasts_due_idx on family_broadcasts (status, scheduled_for);
create index family_broadcasts_clinic_idx on family_broadcasts (clinic_id, scheduled_for);

-- Uma entrega por responsável com login (profile_id): quem tem dois filhos tem
-- duas linhas em guardians com o mesmo profile_id e recebe uma publicação só.
-- notified_* controlam o e-mail de aviso (reenvio na rodada seguinte se falhar).
create table family_broadcast_deliveries (
  broadcast_id uuid not null references family_broadcasts(id) on delete cascade,
  profile_id uuid not null references profiles(id),
  patient_id uuid not null references patients(id),
  feed_post_id uuid not null references feed_posts(id),
  notified_at timestamptz,
  notify_attempts int not null default 0,
  notify_error text,
  created_at timestamptz not null default now(),
  primary key (broadcast_id, profile_id)
);
create index family_broadcast_deliveries_pending_idx
  on family_broadcast_deliveries (broadcast_id) where notified_at is null;

alter table family_broadcasts enable row level security;
alter table family_broadcast_deliveries enable row level security;

-- Só o gestor da clínica enxerga e escreve a biblioteca. A função de publicação
-- e a rota do cron usam service_role/security definer e ignoram a RLS.
create policy family_broadcasts_gestor_read on family_broadcasts for select
  using (clinic_id = current_clinic_id() and app_current_role() = 'gestor');

create policy family_broadcasts_gestor_insert on family_broadcasts for insert
  with check (clinic_id = current_clinic_id() and app_current_role() = 'gestor' and created_by = auth.uid());

create policy family_broadcasts_gestor_update on family_broadcasts for update
  using (clinic_id = current_clinic_id() and app_current_role() = 'gestor')
  with check (clinic_id = current_clinic_id() and app_current_role() = 'gestor');

create policy family_broadcast_deliveries_gestor_read on family_broadcast_deliveries for select
  using (
    app_current_role() = 'gestor'
    and exists (
      select 1 from family_broadcasts b
      where b.id = family_broadcast_deliveries.broadcast_id and b.clinic_id = current_clinic_id()
    )
  );

-- Publica as campanhas vencidas (status 'agendada' e scheduled_for <= now()).
-- Cada campanha roda inteira ou nada (mesma transação da chamada) e a chave
-- primária das entregas torna a repetição inofensiva. Clínica sem autor
-- configurado é pulada: a campanha continua 'agendada' até o app criar o perfil.
-- Devolve quantas entregas (responsáveis) foram criadas.
create function publish_due_family_broadcasts() returns integer
language plpgsql security definer set search_path = public as $$
declare
  b record;
  v_author uuid;
  v_inserted integer;
  v_total integer := 0;
begin
  for b in
    select * from family_broadcasts
    where status = 'agendada' and scheduled_for <= now()
    order by scheduled_for
    for update skip locked
  loop
    select family_broadcast_author_id into v_author from clinics where id = b.clinic_id;
    if v_author is null then
      continue;
    end if;

    with eligible as (
      -- Um responsável com login recebe na criança de vínculo mais antigo.
      select distinct on (g.profile_id) g.profile_id, g.patient_id
      from guardians g
      join patients p on p.id = g.patient_id and p.clinic_id = b.clinic_id and p.status = 'ativo'
      join patient_access pa
        on pa.patient_id = g.patient_id and pa.profile_id = g.profile_id
       and pa.access_type = 'responsavel' and pa.revoked_at is null
      where g.profile_id is not null and g.portal_enabled and g.lgpd_consent_at is not null
      order by g.profile_id, pa.granted_at, g.patient_id
    ),
    todo as (
      select e.profile_id, e.patient_id from eligible e
      where not exists (
        select 1 from family_broadcast_deliveries d
        where d.broadcast_id = b.id and d.profile_id = e.profile_id
      )
    ),
    new_posts as (
      insert into feed_posts (patient_id, author_id, body)
      select distinct t.patient_id, v_author, replace(b.body, '{{responsavel}}', 'família')
      from todo t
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
revoke all on function publish_due_family_broadcasts() from public;
grant execute on function publish_due_family_broadcasts() to service_role;

-- Contagem por campanha para a tela do gestor ("Entregue a N famílias"). security
-- invoker: a RLS das entregas limita o resultado ao gestor da própria clínica.
create function family_broadcast_delivery_counts()
returns table (broadcast_id uuid, delivered integer, emailed integer)
language sql stable security invoker set search_path = public as $$
  select d.broadcast_id, count(*)::int, count(d.notified_at)::int
  from family_broadcast_deliveries d
  group by d.broadcast_id
$$;
revoke all on function family_broadcast_delivery_counts() from public;
grant execute on function family_broadcast_delivery_counts() to authenticated, service_role;
