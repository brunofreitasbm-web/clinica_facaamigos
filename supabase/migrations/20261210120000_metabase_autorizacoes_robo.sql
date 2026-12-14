-- Painel "Autorizações do plano" (área do gestor): respostas do plano lidas pelo robô
-- no portal (portal_robot_jobs.result.plan_check). Views read-only com
-- security_invoker: a RLS de portal_robot_jobs (gestor/supervisor/recepção da
-- clínica) vale para quem consulta. Registros só de consulta (payload.lookup_only,
-- guias antigas) ficam de fora. Mês = mês em que a guia foi enviada ao plano.

create or replace view metabase_autorizacoes_robo_mensal with (security_invoker = true) as
with j as (
  select
    clinic_id,
    date_trunc('month', finished_at at time zone 'America/Belem')::date as mes,
    status,
    (finished_at at time zone 'America/Belem')::date as enviado_em,
    result -> 'plan_check' ->> 'situation' as situacao,
    nullif(result -> 'plan_check' ->> 'authorizedOn', '')::date as autorizado_em
  from portal_robot_jobs
  where status in ('enviado', 'verificar')
    and finished_at is not null
    and payload -> 'lookup_only' is null
    and portal <> 'conecta_iasep_cobranca'
)
select
  clinic_id,
  mes,
  count(*)::int as enviadas,
  count(*) filter (where situacao in ('autorizada', 'parcial', 'negada', 'cancelada'))::int as respondidas,
  count(*) filter (where situacao = 'autorizada')::int as autorizadas,
  count(*) filter (where situacao = 'parcial')::int as parciais,
  count(*) filter (where situacao in ('negada', 'cancelada'))::int as negadas,
  count(*) filter (where situacao is null or situacao in ('pendente', 'nao_encontrada'))::int as sem_resposta,
  round(avg(autorizado_em - enviado_em) filter (where autorizado_em is not null and situacao in ('autorizada', 'parcial')), 1) as dias_ate_resposta
from j
group by clinic_id, mes;

create or replace view metabase_autorizacoes_robo_itens with (security_invoker = true) as
select
  pj.clinic_id,
  date_trunc('month', pj.finished_at at time zone 'America/Belem')::date as mes,
  item ->> 'code' as codigo,
  max(item ->> 'description') as descricao,
  count(*)::int as pedidas,
  count(*) filter (where coalesce((item ->> 'authorized')::int, 0) <= 0 or (item ->> 'canceled')::boolean)::int as negadas
from portal_robot_jobs pj
cross join lateral jsonb_array_elements(coalesce(pj.result -> 'plan_check' -> 'items', '[]'::jsonb)) as item
where pj.status in ('enviado', 'verificar')
  and pj.finished_at is not null
  and pj.payload -> 'lookup_only' is null
    and portal <> 'conecta_iasep_cobranca'
  and pj.result -> 'plan_check' ->> 'situation' in ('autorizada', 'parcial', 'negada', 'cancelada')
group by pj.clinic_id, mes, item ->> 'code';

grant select on metabase_autorizacoes_robo_mensal, metabase_autorizacoes_robo_itens to authenticated;
