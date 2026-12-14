-- BI do particular (cobrança Asaas): recebimentos por mês de vencimento, já com o mês anterior ao lado
-- (regra 1 do AGENTS.md: todo KPI traz comparativo). Somente leitura; security_invoker mantém a RLS de quem consulta.
create or replace view metabase_particular_recebimentos with (security_invoker = true) as
with mensal as (
  select
    c.clinic_id,
    date_trunc('month', i.due_date)::date as mes,
    coalesce(sum(i.amount) filter (where i.status <> 'cancelado'), 0) as emitido,
    coalesce(sum(i.amount) filter (where i.status = 'pago'), 0) as recebido,
    coalesce(sum(i.amount) filter (where i.status in ('pendente', 'atrasado')), 0) as em_aberto,
    coalesce(sum(i.amount) filter (where i.status = 'atrasado' or (i.status = 'pendente' and i.due_date < current_date)), 0) as em_atraso,
    count(*) filter (where i.status <> 'cancelado') as faturas,
    -- dias entre o vencimento e o pagamento (negativo = pagou antes)
    round(avg((i.paid_at at time zone 'America/Belem')::date - i.due_date) filter (where i.status = 'pago' and i.paid_at is not null), 1) as dias_medios_pagamento
  from contract_invoices i
  join patient_contracts c on c.id = i.contract_id
  where c.plan_type = 'particular'
  group by c.clinic_id, date_trunc('month', i.due_date)
)
select
  clinic_id,
  to_char(mes, 'YYYY-MM') as competencia,
  emitido,
  recebido,
  em_aberto,
  em_atraso,
  faturas,
  dias_medios_pagamento,
  lag(recebido) over w as recebido_mes_anterior,
  lag(emitido) over w as emitido_mes_anterior,
  lag(em_atraso) over w as em_atraso_mes_anterior,
  lag(dias_medios_pagamento) over w as dias_medios_mes_anterior
from mensal
window w as (partition by clinic_id order by mes);
