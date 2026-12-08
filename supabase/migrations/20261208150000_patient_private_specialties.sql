-- Particular: o que a família fechou na recepção (specialties.value).
alter table patients add column if not exists private_specialties text[] not null default '{}';

-- "Particular" gravado como se fosse convênio vira particular de verdade.
update patient_insurance pi set is_private = true, insurer_id = null
from insurers i
where i.id = pi.insurer_id and lower(trim(i.name)) = 'particular';

-- BI: pacientes e sessões particulares por especialidade, mês atual x anterior.
create or replace view metabase_private_specialty_kpis with (security_invoker = true) as
with m as (
  select date_trunc('month', now() at time zone 'America/Sao_Paulo') as ini
),
priv as (
  select p.id, p.clinic_id, p.private_specialties
  from patients p
  where exists (select 1 from patient_insurance pi where pi.patient_id = p.id and pi.is_private)
    and p.status not in ('alta', 'evadido')
),
sess as (
  select a.patient_id, a.discipline,
    count(*) filter (where a.starts_at at time zone 'America/Sao_Paulo' >= m.ini) as mes,
    count(*) filter (where a.starts_at at time zone 'America/Sao_Paulo' < m.ini) as anterior
  from appointments a, m
  where a.status = 'realizada'
    and a.starts_at at time zone 'America/Sao_Paulo' >= m.ini - interval '1 month'
  group by 1, 2
)
select priv.clinic_id, s.value as specialty_value, s.label as specialty_label,
  count(distinct priv.id) as patients,
  coalesce(sum(sess.mes), 0) as sessions_month,
  coalesce(sum(sess.anterior), 0) as sessions_prev_month
from priv
cross join lateral unnest(priv.private_specialties) as u(value)
join specialties s on s.clinic_id = priv.clinic_id and s.value = u.value
left join sess on sess.patient_id = priv.id and sess.discipline = u.value
group by priv.clinic_id, s.value, s.label;

-- BI: faturamento particular esperado x faturado.
create or replace view metabase_private_revenue_kpis with (security_invoker = true) as
with m as (
  select date_trunc('month', now() at time zone 'America/Sao_Paulo')::date as ini
),
pat as (
  select p.clinic_id,
    count(*) as patients,
    count(*) filter (where p.created_at at time zone 'America/Sao_Paulo' < m.ini) as patients_prev_month
  from patients p, m
  where exists (select 1 from patient_insurance pi where pi.patient_id = p.id and pi.is_private)
    and p.status not in ('alta', 'evadido')
  group by p.clinic_id
),
exp as (
  select clinic_id, sum(monthly_fee) as expected
  from patient_contracts where plan_type = 'particular' and status = 'ativo'
  group by clinic_id
),
inv as (
  select c.clinic_id,
    sum(i.amount) filter (where i.due_date >= m.ini and i.due_date < m.ini + interval '1 month') as billed_month,
    sum(i.amount) filter (where i.due_date >= m.ini - interval '1 month' and i.due_date < m.ini) as billed_prev_month
  from contract_invoices i
  join patient_contracts c on c.id = i.contract_id and c.plan_type = 'particular'
  cross join m
  where i.status <> 'cancelado'
  group by c.clinic_id
)
select pat.clinic_id, pat.patients, pat.patients_prev_month,
  coalesce(exp.expected, 0) as expected_month,
  coalesce(inv.billed_month, 0) as billed_month,
  coalesce(inv.billed_prev_month, 0) as billed_prev_month
from pat
left join exp using (clinic_id)
left join inv using (clinic_id);
