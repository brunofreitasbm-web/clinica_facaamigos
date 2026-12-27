-- Destaques da equipe: reconhecimento mensal por função, sem nenhum valor pago.
-- Nada de regra fixa no código: ligar/desligar, métricas, pesos, metas, prazos e participantes são dados
-- da clínica, editados em Gestão › Equipe › Destaques › Configurações. Os valores semeados aqui são só a
-- sugestão inicial e o programa nasce DESLIGADO.
--   * A equipe lê só os destaques publicados; a nota de cada um é lida só por ele e pelo gestor.
--   * Publicar grava o retrato do mês (recognition_cycles + recognition_results); mudar a configuração
--     depois não altera mês publicado.
-- Esta migration NÃO é aplicada pelo merge: rodar no Supabase é ação separada e explícita.

create table recognition_settings (
  clinic_id uuid primary key references clinics(id),
  enabled boolean not null default false,
  starts_on date not null check (extract(day from starts_on) = 1),
  min_tasks int not null check (min_tasks between 1 and 1000),
  min_score int not null check (min_score between 0 and 100),
  notice_days int not null check (notice_days between 1 and 31),
  updated_by uuid default auth.uid() references profiles(id),
  updated_at timestamptz not null default now()
);
create index recognition_settings_author_idx on recognition_settings (updated_by);

create table recognition_metrics (
  clinic_id uuid not null references clinics(id),
  role_group text not null check (role_group in ('supervisao', 'recepcao', 'terapeuta', 'faturamento')),
  metric_key text not null,
  enabled boolean not null default true,
  weight numeric(5,2) not null check (weight >= 0 and weight <= 100),
  target_pct numeric(5,2) not null check (target_pct > 0 and target_pct <= 100),
  -- Prazo da métrica, na unidade dela (horas ou dias); nulo quando não há prazo.
  limit_value int check (limit_value between 1 and 365),
  primary key (clinic_id, metric_key)
);

-- Só exceções: sem linha, participa quem é da equipe, está ativo e não é login compartilhado (hidden_in_app).
-- counts_as soma um segundo login da mesma pessoa ao login principal.
create table recognition_people (
  profile_id uuid primary key references profiles(id) on delete cascade,
  clinic_id uuid not null references clinics(id),
  included boolean not null,
  counts_as uuid references profiles(id) on delete set null,
  constraint recognition_people_outro check (counts_as is distinct from profile_id)
);
create index recognition_people_clinic_idx on recognition_people (clinic_id);
create index recognition_people_counts_as_idx on recognition_people (counts_as);

create table recognition_cycles (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  month date not null check (extract(day from month) = 1),
  highlights jsonb not null check (jsonb_typeof(highlights) = 'array'),
  -- Último dia do aviso nas telas iniciais (a equipe não lê a configuração).
  notice_until date not null,
  published_by uuid default auth.uid() references profiles(id),
  published_at timestamptz not null default now(),
  unique (clinic_id, month)
);
create index recognition_cycles_author_idx on recognition_cycles (published_by);

create table recognition_results (
  cycle_id uuid not null references recognition_cycles(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  clinic_id uuid not null references clinics(id),
  role_group text not null check (role_group in ('supervisao', 'recepcao', 'terapeuta', 'faturamento')),
  score numeric(5,1) check (score between 0 and 100),
  tasks int not null check (tasks >= 0),
  position int,
  ranked int not null,
  -- Mês bom: a nota chegou ao mínimo que valia na publicação. É o passo da trilha de conquistas.
  good_month boolean not null,
  items jsonb not null,
  primary key (cycle_id, profile_id)
);
create index recognition_results_profile_idx on recognition_results (profile_id);
create index recognition_results_clinic_idx on recognition_results (clinic_id);

-- Badges: cada um se ganha uma vez e não se perde quando o critério muda depois. Os das métricas contam
-- meses com a meta batida; 'destaque' conta meses entre os destaques; 'constancia' exige meses seguidos;
-- 'trilha_1' a 'trilha_8' são os marcos da trilha de 2 anos e contam os meses bons da própria pessoa.
create table recognition_badges (
  clinic_id uuid not null references clinics(id),
  badge_key text not null,
  enabled boolean not null default true,
  months int not null check (months between 1 and 24),
  primary key (clinic_id, badge_key)
);

create table recognition_awards (
  profile_id uuid not null references profiles(id) on delete cascade,
  badge_key text not null,
  clinic_id uuid not null references clinics(id),
  -- Mês publicado em que a pessoa conquistou; retirar a publicação desfaz a conquista.
  cycle_id uuid not null references recognition_cycles(id) on delete cascade,
  primary key (profile_id, badge_key)
);
create index recognition_awards_clinic_idx on recognition_awards (clinic_id);
create index recognition_awards_cycle_idx on recognition_awards (cycle_id);

-- ---------------------------------------------------------------- apuração

-- Quantas tarefas cada pessoa fez no mês e quantas dentro do combinado (hits/total), por métrica.
-- profile_id nulo: em 'resposta', família que ficou sem resposta humana; nas demais, a área toda (o sistema não
-- guarda quem confirmou a sessão, anexou o documento etc.). 'acesso' lista quem da recepção e do faturamento
-- entrou no sistema do mês em diante: número de área não vira nota de login que ninguém usa.
create function recognition_measure(p_month date)
returns table (metric_key text, profile_id uuid, hits bigint, total bigint)
language plpgsql stable security definer set search_path = public as
$$
#variable_conflict use_column
declare
  v_clinic uuid := current_clinic_id();
  v_from timestamptz := date_trunc('month', p_month)::timestamp at time zone 'America/Belem';
  v_to timestamptz := (date_trunc('month', p_month) + interval '1 month')::timestamp at time zone 'America/Belem';
  v_billed date := (date_trunc('month', p_month) - interval '1 month')::date;
begin
  if app_current_role() is distinct from 'gestor' then
    raise exception 'apenas_gestor' using errcode = '42501';
  end if;

  return query
  with lim as (
    select m.metric_key as k, m.limit_value as v from recognition_metrics m where m.clinic_id = v_clinic
  ),
  resposta as (
    select fm.sent_by as who,
           business_minutes_between(v_clinic, ca.escalated_at, fm.sent_at)
             <= (select v from lim where k = 'resposta') * 60 as ok
    from conversation_attendances ca
    left join lateral (
      select m.sent_by, m.sent_at from messages m
      where m.conversation_id = ca.conversation_id and m.sender_type = 'agent'
        and m.sent_at > ca.escalated_at and m.sent_at <= coalesce(ca.closed_at, 'infinity')
      order by m.sent_at limit 1
    ) fm on true
    where ca.clinic_id = v_clinic and ca.escalated_at >= v_from and ca.escalated_at < v_to
  ),
  pts as (
    select tp.approved_by as who,
           tp.approved_at <= an.primeira + make_interval(days => (select v from lim where k = 'pts')) as ok
    from treatment_plans tp
    join patients p on p.id = tp.patient_id and p.clinic_id = v_clinic
    join lateral (select min(conducted_at) as primeira from anamneses where patient_id = tp.patient_id) an
      on an.primeira is not null
    where tp.approved_by is not null and tp.approved_at >= v_from and tp.approved_at < v_to
  ),
  cadastro as (
    -- Prazo em dias de funcionamento da clínica, sem contar o dia em que o cadastro chegou.
    select coalesce(rd.validated_by, rd.rejected_by) as who,
           (select count(*) from generate_series(
                (rd.processed_at at time zone 'America/Belem')::date + 1,
                (coalesce(rd.validated_at, rd.rejected_at) at time zone 'America/Belem')::date,
                interval '1 day') g(dia)
             where exists (select 1 from clinic_business_hours h
                            where h.clinic_id = v_clinic and h.day_of_week = extract(dow from g.dia)))
             <= (select v from lim where k = 'cadastro') as ok
    from registration_drafts rd
    where rd.clinic_id = v_clinic and rd.processed_at is not null
      and coalesce(rd.validated_by, rd.rejected_by) is not null
      and coalesce(rd.validated_at, rd.rejected_at) >= v_from and coalesce(rd.validated_at, rd.rejected_at) < v_to
  ),
  sessoes as (
    select a.id, a.therapist_id as who, a.status, a.starts_at, a.ends_at, a.cancelled_at, a.is_evaluation,
           a.confirmed_at, a.cancel_reason
    from appointments a
    join patients p on p.id = a.patient_id and p.clinic_id = v_clinic
    where a.starts_at >= v_from and a.starts_at < v_to
      and not coalesce(a.is_family_meeting, false) and not coalesce(a.is_patient_feedback, false)
  ),
  todas as (
    select 'resposta'::text as k, who, ok from resposta
    union all select 'pts', who, ok from pts
    union all select 'cadastro', who, ok from cadastro
    union all
    -- Sessão cujo prazo ainda não venceu só entra se a evolução já existe.
    select 'evolucao', s.who, n.feita
    from sessoes s
    cross join lateral (select s.ends_at + make_interval(hours => (select v from lim where k = 'evolucao')) as prazo) l
    cross join lateral (select exists (select 1 from session_notes sn
        where sn.appointment_id = s.id and sn.created_at_server <= l.prazo) as feita) n
    where s.who is not null and s.status = 'realizada' and (n.feita or l.prazo < now())
    union all
    -- Avaliação ainda não tem metas do plano, então fica de fora.
    select 'metas_sessao', s.who,
           exists (select 1 from trial_data td where td.appointment_id = s.id)
           or exists (select 1 from session_notes sn where sn.appointment_id = s.id
                and case when jsonb_typeof(sn.structured -> 'metas_trabalhadas') = 'array'
                         then jsonb_array_length(sn.structured -> 'metas_trabalhadas') > 0 else false end)
    from sessoes s where s.who is not null and s.status = 'realizada' and not coalesce(s.is_evaluation, false)
    union all
    select 'sem_cancelamento', s.who,
           not (s.status = 'cancelada_terapeuta' and s.cancelled_at is not null
                and s.starts_at - s.cancelled_at < make_interval(hours => (select v from lim where k = 'sem_cancelamento')))
    from sessoes s
    where s.who is not null and s.status in ('realizada', 'falta_familia', 'cancelada_familia', 'cancelada_terapeuta', 'cancelada_clinica')
    union all
    select 'confirmacao', null::uuid,
           coalesce((s.confirmed_at at time zone 'America/Belem')::date < (s.starts_at at time zone 'America/Belem')::date, false)
    from sessoes s
    where s.starts_at < now() and s.status in ('agendada', 'confirmada', 'realizada', 'falta_familia')
    union all
    select 'motivo', null::uuid, nullif(trim(s.cancel_reason), '') is not null
    from sessoes s
    where s.starts_at < now()
      and s.status in ('falta_familia', 'cancelada_familia', 'cancelada_terapeuta', 'cancelada_clinica')
    union all
    -- Conta o pedido de renovação, que é o que a recepção controla; a aprovação depende do convênio.
    select 'renovacao', null::uuid, n.pedida
    from authorizations a
    join patient_insurance pi on pi.id = a.patient_insurance_id
    join patients p on p.id = pi.patient_id and p.clinic_id = v_clinic and p.status not in ('arquivado', 'alta', 'evadido')
    cross join lateral (select a.valid_to - (select v from lim where k = 'renovacao') as prazo) l
    cross join lateral (select exists (select 1 from authorizations n where n.previous_authorization_id = a.id
        and (n.requested_at at time zone 'America/Belem')::date <= l.prazo) as pedida) n
    where a.status not in ('pendente', 'negada') and a.valid_to >= p_month
      and a.valid_to < (p_month + interval '1 month')::date
      and (n.pedida or l.prazo < (now() at time zone 'America/Belem')::date)
    union all
    -- Mesma regra do PRD 10.1: os documentos de entrada anexados antes da 1ª sessão; carteirinha só de convênio.
    select 'documentos', null::uuid,
           (select count(distinct d.category) from documents d
             where d.patient_id = p.id and d.uploaded_at <= p.first_session_at
               and d.category in ('pedido_medico', 'documento_responsavel', 'termo_lgpd', 'termo_imagem', 'contrato')) = 5
           and (not exists (select 1 from patient_insurance pi where pi.patient_id = p.id and pi.is_private = false)
                or exists (select 1 from documents d where d.patient_id = p.id and d.category = 'carteirinha'
                            and d.uploaded_at <= p.first_session_at))
    from patients p
    where p.clinic_id = v_clinic and p.first_session_at >= v_from and p.first_session_at < v_to
    union all
    select 'acesso', pr.id, true
    from profiles pr join auth.users u on u.id = pr.id
    where pr.clinic_id = v_clinic and pr.role in ('recepcao', 'faturamento') and u.last_sign_in_at >= v_from
    union all
    -- Faturamento olha a competência anterior: é ela que se fecha e se cobra durante o mês apurado.
    select 'sem_glosa', null::uuid, bi.status is distinct from 'glosado'
    from billing_items bi
    join billing_periods bp on bp.id = bi.billing_period_id and bp.competence_month = v_billed
    join insurers i on i.id = bp.insurer_id and i.clinic_id = v_clinic
    union all
    select 'lote_no_prazo', null::uuid,
           coalesce(bp.exported_at < v_from + make_interval(days => (select v from lim where k = 'lote_no_prazo')), false)
    from billing_periods bp
    join insurers i on i.id = bp.insurer_id and i.clinic_id = v_clinic
    where bp.competence_month = v_billed
  )
  select t.k, t.who, count(*) filter (where t.ok), count(*) from todas t group by t.k, t.who;
end
$$;

-- Login principal de quem está na sessão: quem tem dois logins vê o mesmo resultado nos dois.
create function recognition_my_profile() returns uuid
  language sql stable security definer set search_path = public as
$$ select coalesce((select counts_as from recognition_people where profile_id = auth.uid()), auth.uid()) $$;

create function recognition_is_on(p_clinic uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce((select enabled from recognition_settings where clinic_id = p_clinic), false) $$;

-- Publica o mês inteiro ou nada. Sem security definer: a RLS confere que é o gestor.
create function recognition_publish(p_month date, p_highlights jsonb, p_results jsonb) returns uuid
  language plpgsql set search_path = public as
$$
declare
  v_id uuid;
begin
  insert into recognition_cycles (clinic_id, month, highlights, notice_until)
  select s.clinic_id, p_month, p_highlights, (now() at time zone 'America/Belem')::date + s.notice_days - 1
    from recognition_settings s where s.clinic_id = current_clinic_id() and s.enabled
  returning id into v_id;
  if v_id is null then
    raise exception 'programa_desligado' using errcode = '42501';
  end if;
  insert into recognition_results (cycle_id, clinic_id, profile_id, role_group, score, tasks, position, ranked, good_month, items)
  select v_id, s.clinic_id, r.profile_id, r.role_group, r.score, r.tasks, r.position, r.ranked,
         coalesce(r.score >= s.min_score, false), r.items
  from jsonb_to_recordset(p_results)
    as r(profile_id uuid, role_group text, score numeric, tasks int, position int, ranked int, items jsonb)
  join recognition_settings s on s.clinic_id = current_clinic_id();

  with feitos as (
    -- Meta batida só conta no mês em que a pessoa fez o mínimo de tarefas (tem posição).
    select r.profile_id, c.month, i.item ->> 'key' as k
    from recognition_results r
    join recognition_cycles c on c.id = r.cycle_id
    cross join lateral jsonb_array_elements(r.items) as i(item)
    where r.clinic_id = current_clinic_id() and r.position is not null
      and (i.item ->> 'pct')::numeric >= (i.item ->> 'meta')::numeric
    union
    -- Sem exigir o mínimo de tarefas: quem tem pouco movimento também anda na trilha.
    select r.profile_id, c.month, 'trilha'
    from recognition_results r join recognition_cycles c on c.id = r.cycle_id
    where r.clinic_id = current_clinic_id() and r.good_month
    union
    select (h.item ->> 'pessoaId')::uuid, c.month, 'destaque'
    from recognition_cycles c
    cross join lateral jsonb_array_elements(c.highlights) as h(item)
    where c.clinic_id = current_clinic_id()
  )
  insert into recognition_awards (profile_id, badge_key, clinic_id, cycle_id)
  select f.profile_id, b.badge_key, b.clinic_id, v_id
  from recognition_badges b
  join feitos f on f.k = case when b.badge_key = 'constancia' then 'destaque'
                            when b.badge_key like 'trilha%' then 'trilha' else b.badge_key end
    and (b.badge_key <> 'constancia'
         or (f.month <= p_month and f.month > p_month - make_interval(months => b.months)))
  where b.clinic_id = current_clinic_id() and b.enabled
  group by f.profile_id, b.badge_key, b.clinic_id, b.months
  having count(*) >= b.months
  on conflict (profile_id, badge_key) do nothing;
  return v_id;
end
$$;

-- Salva a configuração inteira de uma vez (programa, métricas, pessoas e badges).
create function recognition_save_config(p_settings jsonb, p_metrics jsonb, p_people jsonb, p_badges jsonb) returns void
  language plpgsql set search_path = public as
$$
begin
  update recognition_settings s
     set starts_on = r.starts_on, min_tasks = r.min_tasks, min_score = r.min_score,
         notice_days = r.notice_days, updated_by = auth.uid(), updated_at = now()
    from jsonb_to_record(p_settings) as r(starts_on date, min_tasks int, min_score int, notice_days int)
   where s.clinic_id = current_clinic_id();
  if not found then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
  update recognition_metrics m
     set enabled = r.enabled, weight = r.weight, target_pct = r.target_pct, limit_value = r.limit_value
    from jsonb_to_recordset(p_metrics)
      as r(metric_key text, enabled boolean, weight numeric, target_pct numeric, limit_value int)
   where m.clinic_id = current_clinic_id() and m.metric_key = r.metric_key;
  update recognition_badges b set enabled = r.enabled, months = r.months
    from jsonb_to_recordset(p_badges) as r(badge_key text, enabled boolean, months int)
   where b.clinic_id = current_clinic_id() and b.badge_key = r.badge_key;
  insert into recognition_people (profile_id, clinic_id, included, counts_as)
  select r.profile_id, current_clinic_id(), r.included, r.counts_as
    from jsonb_to_recordset(p_people) as r(profile_id uuid, included boolean, counts_as uuid)
  on conflict (profile_id) do update set included = excluded.included, counts_as = excluded.counts_as;
end
$$;

revoke execute on function recognition_measure(date), recognition_my_profile(), recognition_is_on(uuid),
  recognition_publish(date, jsonb, jsonb), recognition_save_config(jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function recognition_measure(date), recognition_my_profile(), recognition_is_on(uuid),
  recognition_publish(date, jsonb, jsonb), recognition_save_config(jsonb, jsonb, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------- RLS

do $$
declare
  tabela text;
  gestor constant text := 'clinic_id = (select current_clinic_id()) and (select app_current_role()) = ''gestor''';
begin
  foreach tabela in array array['recognition_settings', 'recognition_metrics', 'recognition_people',
      'recognition_cycles', 'recognition_results', 'recognition_badges', 'recognition_awards'] loop
    execute format('alter table %I enable row level security', tabela);
    execute format('revoke all on %I from anon, authenticated', tabela);
    execute format('grant select, insert, update, delete on %I to authenticated', tabela);
    execute format('create policy %I on %I for all to authenticated using (%s) with check (%s)',
                   tabela || '_gestor', tabela, gestor, gestor);
  end loop;
end
$$;

-- Equipe: só destaques publicados, e só com o programa ligado.
create policy recognition_cycles_equipe on recognition_cycles for select to authenticated
  using (clinic_id = (select current_clinic_id())
         and (select app_current_role()) in ('supervisor', 'terapeuta', 'recepcao', 'faturamento')
         and (select recognition_is_on((select current_clinic_id()))));

-- Cada um lê só a própria nota.
create policy recognition_results_proprio on recognition_results for select to authenticated
  using (clinic_id = (select current_clinic_id())
         and profile_id = (select recognition_my_profile())
         and (select app_current_role()) in ('supervisor', 'terapeuta', 'recepcao', 'faturamento')
         and (select recognition_is_on((select current_clinic_id()))));

create policy recognition_awards_proprio on recognition_awards for select to authenticated
  using (clinic_id = (select current_clinic_id())
         and profile_id = (select recognition_my_profile())
         and (select app_current_role()) in ('supervisor', 'terapeuta', 'recepcao', 'faturamento')
         and (select recognition_is_on((select current_clinic_id()))));

-- O que dá para conquistar é público para a equipe.
create policy recognition_badges_equipe on recognition_badges for select to authenticated
  using (clinic_id = (select current_clinic_id())
         and (select app_current_role()) in ('supervisor', 'terapeuta', 'recepcao', 'faturamento')
         and (select recognition_is_on((select current_clinic_id()))));

-- ---------------------------------------------------------------- sugestão inicial (programa desligado)

insert into recognition_settings (clinic_id, enabled, starts_on, min_tasks, min_score, notice_days)
select id, false, date '2027-01-01', 10, 70, 7 from clinics;

insert into recognition_metrics (clinic_id, role_group, metric_key, weight, target_pct, limit_value)
select c.id, m.* from clinics c cross join (values
  ('supervisao', 'pts', 60, 90, 50),
  ('supervisao', 'cadastro', 40, 90, 1),
  ('recepcao', 'resposta', 30, 80, 1),
  ('recepcao', 'confirmacao', 25, 95, null),
  ('recepcao', 'renovacao', 20, 90, 7),
  ('recepcao', 'documentos', 15, 95, null),
  ('recepcao', 'motivo', 10, 95, null),
  ('terapeuta', 'evolucao', 50, 98, 24),
  ('terapeuta', 'metas_sessao', 30, 95, null),
  ('terapeuta', 'sem_cancelamento', 20, 98, 24),
  ('faturamento', 'sem_glosa', 60, 96, null),
  ('faturamento', 'lote_no_prazo', 40, 100, 5)
) as m(role_group, metric_key, weight, target_pct, limit_value);

insert into recognition_badges (clinic_id, badge_key, months)
select c.id, b.* from clinics c cross join (values
  ('resposta', 1), ('confirmacao', 1), ('renovacao', 1), ('documentos', 1), ('motivo', 1),
  ('pts', 1), ('cadastro', 1), ('evolucao', 1), ('metas_sessao', 1), ('sem_cancelamento', 1),
  ('sem_glosa', 1), ('lote_no_prazo', 1), ('destaque', 1), ('constancia', 3),
  ('trilha_1', 1), ('trilha_2', 3), ('trilha_3', 6), ('trilha_4', 9),
  ('trilha_5', 12), ('trilha_6', 15), ('trilha_7', 18), ('trilha_8', 21)
) as b(badge_key, months);
