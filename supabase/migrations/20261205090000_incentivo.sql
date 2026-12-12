-- Incentivo de pacotes particulares: parte da mensalidade recebida é dividida com a equipe por função.
-- Nada de valor fixo aqui: funções, percentuais, meta de presença, parcelas e datas são dados da
-- clínica, editados em Gestão › Incentivo › Configurações.
--   * Só gera incentivo o paciente que o gestor marcou (incentive_enrollments).
--   * Lançamento (incentive_entries) só se acrescenta: guarda o retrato (percentual, base, pessoa)
--     da época. Correção vira lançamento de ajuste; nada se altera nem se apaga.
--   * Mês fechado não recebe lançamento novo; pagamento só de mês fechado.
-- Esta migration NÃO é aplicada pelo merge: rodar no Supabase é ação separada e explícita.

create table incentive_campaigns (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  starts_on date not null,
  ends_on date not null,
  -- Peso da 1ª parcela (pagamento confirmado) em pontos-base; a 2ª (meta de presença) leva o resto.
  first_installment_bp int not null check (first_installment_bp between 0 and 10000),
  -- Meta de presença sobre as sessões do pacote no mês, em pontos-base.
  attendance_target_bp int not null check (attendance_target_bp between 0 and 10000),
  pay_day int check (pay_day between 1 and 31),
  active boolean not null default true,
  created_by uuid default auth.uid() references profiles(id),
  created_at timestamptz not null default now(),
  constraint incentive_campaigns_periodo check (ends_on >= starts_on)
);
create index incentive_campaigns_clinic_idx on incentive_campaigns (clinic_id, starts_on desc);
create index incentive_campaigns_author_idx on incentive_campaigns (created_by);

-- 'clinica': a pessoa da função vale para todos os pacientes marcados (incentive_role_members).
-- 'paciente': a pessoa é escolhida em cada paciente marcado (incentive_enrollment_people).
create table incentive_roles (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  description text check (length(description) <= 500),
  percent_bp int not null check (percent_bp between 0 and 10000),
  scope text not null default 'clinica' check (scope in ('clinica', 'paciente')),
  position int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (clinic_id, name)
);

create table incentive_role_members (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  role_id uuid not null references incentive_roles(id),
  profile_id uuid not null references profiles(id),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (role_id, profile_id)
);
-- Quem ocupa a função da clínica é uma pessoa por vez; trocar encerra a anterior (active = false).
create unique index incentive_role_members_ativo_key on incentive_role_members (role_id) where active;
create index incentive_role_members_profile_idx on incentive_role_members (profile_id);
create index incentive_role_members_clinic_idx on incentive_role_members (clinic_id, role_id);

create table incentive_enrollments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  campaign_id uuid not null references incentive_campaigns(id),
  patient_id uuid not null references patients(id),
  -- Só pagamento a partir desta data gera incentivo (marcação vale daqui para frente).
  starts_on date not null,
  ends_on date,
  change_reason text check (length(change_reason) <= 300),
  marked_by uuid default auth.uid() references profiles(id),
  created_at timestamptz not null default now(),
  constraint incentive_enrollments_periodo check (ends_on is null or ends_on >= starts_on)
);
create unique index incentive_enrollments_aberta_key on incentive_enrollments (campaign_id, patient_id)
  where ends_on is null;
create index incentive_enrollments_patient_idx on incentive_enrollments (patient_id);
create index incentive_enrollments_author_idx on incentive_enrollments (marked_by);

create table incentive_enrollment_people (
  enrollment_id uuid not null references incentive_enrollments(id),
  clinic_id uuid not null references clinics(id),
  role_id uuid not null references incentive_roles(id),
  profile_id uuid not null references profiles(id),
  primary key (enrollment_id, role_id)
);
create index incentive_enrollment_people_role_idx on incentive_enrollment_people (role_id);
create index incentive_enrollment_people_profile_idx on incentive_enrollment_people (profile_id);

create table incentive_entries (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  campaign_id uuid not null references incentive_campaigns(id),
  charge_id uuid not null references contract_invoices(id),
  patient_id uuid not null references patients(id),
  role_id uuid not null references incentive_roles(id),
  profile_id uuid not null references profiles(id),
  -- 1 = pagamento confirmado, 2 = meta de presença, 0 = ajuste de compensação.
  installment smallint not null check (installment in (0, 1, 2)),
  kind text not null check (kind in ('normal', 'ajuste')),
  -- Retrato da época: mudar percentual ou pessoa depois não altera o lançamento.
  percent_bp int not null check (percent_bp between 0 and 10000),
  base_cents int not null check (base_cents >= 0),
  total_cents int not null check (total_cents >= 0),
  amount_cents int not null,
  competence date not null check (extract(day from competence) = 1),
  created_by uuid default auth.uid() references profiles(id),
  created_at timestamptz not null default now(),
  -- Idempotência: uma parcela por mensalidade e função.
  unique (charge_id, installment, role_id),
  constraint incentive_entries_tipo check ((installment = 0) = (kind = 'ajuste'))
);
create index incentive_entries_competence_idx on incentive_entries (clinic_id, competence, profile_id);
create index incentive_entries_profile_idx on incentive_entries (profile_id);
create index incentive_entries_patient_idx on incentive_entries (patient_id);
create index incentive_entries_campaign_idx on incentive_entries (campaign_id);
create index incentive_entries_role_idx on incentive_entries (role_id);
create index incentive_entries_author_idx on incentive_entries (created_by);

create table incentive_closings (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  competence date not null check (extract(day from competence) = 1),
  summary jsonb not null,
  closed_at timestamptz not null default now(),
  closed_by uuid default auth.uid() references profiles(id),
  unique (clinic_id, competence)
);
create index incentive_closings_author_idx on incentive_closings (closed_by);

create table incentive_payments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  competence date not null check (extract(day from competence) = 1),
  profile_id uuid not null references profiles(id),
  amount_cents int not null check (amount_cents > 0),
  paid_on date not null,
  registered_by uuid default auth.uid() references profiles(id),
  created_at timestamptz not null default now(),
  unique (clinic_id, competence, profile_id)
);
create index incentive_payments_profile_idx on incentive_payments (profile_id);
create index incentive_payments_author_idx on incentive_payments (registered_by);

-- ---------------------------------------------------------------- travas

create function incentive_month_closed(p_clinic uuid, p_competence date) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from incentive_closings
                   where clinic_id = p_clinic and competence = date_trunc('month', p_competence)::date) $$;

create function incentive_entry_lock() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if incentive_month_closed(new.clinic_id, new.competence) then
    raise exception 'competencia_fechada' using errcode = '23514';
  end if;
  return new;
end
$$;
create trigger incentive_entries_lock before insert on incentive_entries
  for each row execute function incentive_entry_lock();

-- Só se paga mês fechado, e o valor é o do extrato (soma dos lançamentos do mês para a pessoa).
create function incentive_payment_check() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare
  v_total bigint;
begin
  if not incentive_month_closed(new.clinic_id, new.competence) then
    raise exception 'competencia_aberta' using errcode = '23514';
  end if;
  select coalesce(sum(amount_cents), 0) into v_total from incentive_entries
   where clinic_id = new.clinic_id and competence = new.competence and profile_id = new.profile_id;
  if new.amount_cents <> v_total then
    raise exception 'valor_diferente_do_extrato' using errcode = '23514';
  end if;
  return new;
end
$$;
create trigger incentive_payments_check before insert on incentive_payments
  for each row execute function incentive_payment_check();

revoke execute on function incentive_month_closed(uuid, date), incentive_entry_lock(),
  incentive_payment_check() from public, anon, authenticated;

-- ---------------------------------------------------------------- RLS

do $$
declare
  tabela text;
  gestao constant text := 'clinic_id = current_clinic_id() and app_current_role() in (''gestor'', ''supervisor'')';
  gestor constant text := 'clinic_id = current_clinic_id() and app_current_role() = ''gestor''';
begin
  foreach tabela in array array['incentive_campaigns', 'incentive_roles', 'incentive_role_members',
      'incentive_enrollments', 'incentive_enrollment_people', 'incentive_entries',
      'incentive_closings', 'incentive_payments'] loop
    execute format('alter table %I enable row level security', tabela);
    execute format('revoke all on %I from anon, authenticated', tabela);
    execute format('grant select on %I to authenticated', tabela);
  end loop;

  -- Configuração: gestão lê; só o gestor grava. Nada se apaga.
  foreach tabela in array array['incentive_campaigns', 'incentive_roles', 'incentive_role_members',
      'incentive_enrollments', 'incentive_enrollment_people'] loop
    execute format('create policy %I on %I for select to authenticated using (%s)', tabela || '_read', tabela, gestao);
    execute format('grant insert on %I to authenticated', tabela);
    execute format('create policy %I on %I for insert to authenticated with check (%s)', tabela || '_insert', tabela, gestor);
  end loop;

  grant update (name, active, pay_day) on incentive_campaigns to authenticated;
  grant update (name, description, percent_bp, scope, position, active) on incentive_roles to authenticated;
  grant update (active) on incentive_role_members to authenticated;
  grant update (ends_on, change_reason) on incentive_enrollments to authenticated;
  grant delete on incentive_enrollment_people to authenticated;
  foreach tabela in array array['incentive_campaigns', 'incentive_roles', 'incentive_role_members',
      'incentive_enrollments'] loop
    execute format('create policy %I on %I for update to authenticated using (%s) with check (%s)',
                   tabela || '_update', tabela, gestor, gestor);
  end loop;
  create policy incentive_enrollment_people_delete on incentive_enrollment_people
    for delete to authenticated using (clinic_id = current_clinic_id() and app_current_role() = 'gestor');

  -- Lançamentos: a gestão lê tudo; cada pessoa lê só os seus. Gestor e supervisão acrescentam; ninguém altera.
  create policy incentive_entries_read on incentive_entries for select to authenticated
    using (clinic_id = current_clinic_id()
           and (app_current_role() in ('gestor', 'supervisor') or profile_id = (select auth.uid())));
  grant insert on incentive_entries to authenticated;
  create policy incentive_entries_insert on incentive_entries for insert to authenticated
    with check (clinic_id = current_clinic_id() and app_current_role() = 'gestor');

  create policy incentive_closings_read on incentive_closings for select to authenticated
    using (clinic_id = current_clinic_id());
  grant insert on incentive_closings to authenticated;
  create policy incentive_closings_insert on incentive_closings for insert to authenticated
    with check (clinic_id = current_clinic_id() and app_current_role() = 'gestor');
  create policy incentive_payments_read on incentive_payments for select to authenticated
    using (clinic_id = current_clinic_id()
           and (app_current_role() in ('gestor', 'supervisor') or profile_id = (select auth.uid())));
  grant insert on incentive_payments to authenticated;
  create policy incentive_payments_insert on incentive_payments for insert to authenticated
    with check (clinic_id = current_clinic_id() and app_current_role() = 'gestor');
end
$$;

-- A pessoa lê o nome das funções em que tem lançamento, sem ler a configuração inteira.
create policy incentive_roles_own_read on incentive_roles for select to authenticated
  using (clinic_id = current_clinic_id()
         and exists (select 1 from incentive_entries e
                      where e.role_id = incentive_roles.id and e.profile_id = (select auth.uid())));

comment on table incentive_entries is
  'Lançamentos do Incentivo: só se acrescentam. Estorno e cancelamento viram lançamento de ajuste.';
