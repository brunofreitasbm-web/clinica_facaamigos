-- Painel "Plano 2027" (Gestão > Visão geral) e Grão-Pará no financeiro consolidado.
--
-- O repositório é público: aqui vai só a estrutura. Metas, gatilhos, responsáveis e
-- ações do plano são dado de negócio e ficam apenas no banco (plan_indicators).

create table if not exists plan_indicators (
  key text primary key,
  owner text not null,
  action text not null,
  -- {"AAAA-MM": meta}: cada valor vale a partir do mês da chave até a próxima chave.
  targets jsonb not null default '{}'::jsonb,
  trigger_value numeric(12,2),
  -- Antes deste mês o gatilho não dispara (meta ainda em preparação).
  trigger_from date,
  updated_at timestamptz not null default now()
);
comment on table plan_indicators is 'Meta, gatilho, responsável e ação de cada indicador do plano. As regras de cálculo ficam em lib/plan-indicators/rules.ts.';

create table if not exists plan_indicator_entries (
  key text not null check (key in ('faturado_clinica', 'iasep_atraso', 'glosa', 'gasto_anuncios', 'folha_variavel')),
  competence_month date not null check (extract(day from competence_month) = 1),
  value numeric(12,2) not null check (value >= 0),
  updated_by uuid references profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (key, competence_month)
);
comment on table plan_indicator_entries is 'Os 5 números do plano digitados uma vez por mês, que nenhum sistema fornece.';
create index if not exists plan_indicator_entries_updated_by_idx on plan_indicator_entries (updated_by);

alter table plan_indicators enable row level security;
alter table plan_indicator_entries enable row level security;

create policy plan_indicators_read on plan_indicators for select to authenticated
  using ((select app_current_role()) = 'gestor');

create policy plan_indicator_entries_read on plan_indicator_entries for select to authenticated
  using ((select app_current_role()) = 'gestor');
create policy plan_indicator_entries_insert on plan_indicator_entries for insert to authenticated
  with check ((select app_current_role()) = 'gestor' and updated_by = (select auth.uid()));
create policy plan_indicator_entries_update on plan_indicator_entries for update to authenticated
  using ((select app_current_role()) = 'gestor')
  with check ((select app_current_role()) = 'gestor' and updated_by = (select auth.uid()));
create policy plan_indicator_entries_delete on plan_indicator_entries for delete to authenticated
  using ((select app_current_role()) = 'gestor');

-- Playground Grão-Pará como 4ª unidade do financeiro consolidado.
alter table fa_fin_units drop constraint if exists fa_fin_units_slug_check;
alter table fa_fin_units add constraint fa_fin_units_slug_check
  check (slug in ('playground', 'playground_grao_para', 'circuito', 'clinica'));
insert into fa_fin_units (slug, nome, fonte) values
  ('playground_grao_para', 'Playground (Bosque Grão-Pará)', 'pos_live')
on conflict (slug) do nothing;
