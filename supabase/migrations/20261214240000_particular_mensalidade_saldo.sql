-- Pacote particular como mensalidade: forma de pagamento, desconto de pontualidade e saldo de sessões.
-- NÃO aplicada em produção: aplicar é ação separada pedida pelo dono do projeto.

-- 1) Padrão da clínica (Gestor > Configurações > Mensalidade particular).
create table if not exists public.particular_billing_config (
  clinic_id uuid primary key references public.clinics(id),
  invoice_day int not null default 10 check (invoice_day between 1 and 31),
  desconto_pct numeric(5,2) check (desconto_pct is null or (desconto_pct > 0 and desconto_pct < 100)),
  desconto_ate_dia int check (desconto_ate_dia is null or desconto_ate_dia between 1 and 31),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
alter table public.particular_billing_config enable row level security;
drop policy if exists particular_billing_config_read on public.particular_billing_config;
drop policy if exists particular_billing_config_write on public.particular_billing_config;
create policy particular_billing_config_read on public.particular_billing_config
  for select using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'));
create policy particular_billing_config_write on public.particular_billing_config
  for all using (clinic_id = current_clinic_id() and app_current_role() = 'gestor')
  with check (clinic_id = current_clinic_id() and app_current_role() = 'gestor');

-- 2) Contrato: forma de pagamento e exceção de desconto (nulo = usa o padrão da clínica).
alter table public.patient_contracts
  add column if not exists payment_method text not null default 'asaas_boleto_pix'
    check (payment_method in ('asaas_boleto_pix', 'cartao_clinica', 'link_recorrente', 'direto')),
  add column if not exists desconto_pct numeric(5,2) check (desconto_pct is null or (desconto_pct > 0 and desconto_pct < 100)),
  add column if not exists desconto_ate_dia int check (desconto_ate_dia is null or desconto_ate_dia between 1 and 31);

-- 3) Fatura: desconto concedido até a data limite e valor realmente recebido.
-- `amount` continua sendo o valor cheio; o Asaas aplica o desconto no boleto.
alter table public.contract_invoices
  add column if not exists desconto_pct numeric(5,2),
  add column if not exists desconto_ate date,
  add column if not exists paid_amount numeric(10,2);

-- 4) Créditos de sessões adquiridas (saldo = créditos - sessões realizadas desde valid_from).
create table if not exists public.package_session_credits (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  contract_id uuid references public.patient_contracts(id) on delete set null,
  invoice_id uuid references public.contract_invoices(id) on delete set null,
  sessions int not null check (sessions > 0),
  kind text not null default 'compra' check (kind in ('compra', 'ajuste')),
  valid_from date not null default current_date,
  note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists package_session_credits_patient_idx on public.package_session_credits (patient_id);
create unique index if not exists package_session_credits_invoice_uidx on public.package_session_credits (invoice_id) where invoice_id is not null;
alter table public.package_session_credits enable row level security;
drop policy if exists package_session_credits_all on public.package_session_credits;
create policy package_session_credits_all on public.package_session_credits
  for all using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'))
  with check (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'));

-- 5) Fatura mensal do pacote: grava o desconto vigente e credita as sessões quando a forma de pagamento credita ao gerar.
create or replace function public.generate_package_invoices(
  p_month date default (date_trunc('month', (now() at time zone 'America/Sao_Paulo')))::date
) returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  c record;
  v_due_date date;
  v_created int := 0;
  v_amount numeric(10,2);
  v_pct numeric(5,2);
  v_ate_dia int;
  v_limite date;
  v_inv uuid;
  v_month date := date_trunc('month', p_month)::date;
  v_last date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
begin
  for c in
    select pc.id, pc.clinic_id, pc.patient_id, pc.monthly_fee, pc.unit_price, pc.sessions_per_month, pc.invoice_day, pc.payment_method,
           coalesce(pc.desconto_pct, cfg.desconto_pct) as desconto_pct,
           coalesce(pc.desconto_ate_dia, cfg.desconto_ate_dia) as desconto_ate_dia
    from patient_contracts pc
    left join particular_billing_config cfg on cfg.clinic_id = pc.clinic_id
    where pc.status = 'ativo' and pc.billing_mode = 'pacote'
      and (pc.monthly_fee > 0 or (pc.unit_price is not null and pc.sessions_per_month is not null))
  loop
    v_amount := case when c.monthly_fee > 0 then c.monthly_fee else c.unit_price * c.sessions_per_month end;
    v_due_date := least((v_month + (c.invoice_day - 1) * interval '1 day')::date, v_last);

    -- Desconto só vale com % válido e dia limite até o vencimento.
    v_pct := null; v_limite := null;
    if c.desconto_pct is not null and c.desconto_pct > 0 and c.desconto_pct < 100
       and c.desconto_ate_dia is not null and c.desconto_ate_dia between 1 and c.invoice_day then
      v_pct := c.desconto_pct;
      v_limite := least((v_month + (c.desconto_ate_dia - 1) * interval '1 day')::date, v_last);
    end if;

    v_inv := null;
    insert into contract_invoices (contract_id, due_date, amount, status, reference_month, description, desconto_pct, desconto_ate)
    values (
      c.id, v_due_date, v_amount, 'pendente', v_month,
      (case
        when c.sessions_per_month is not null
          then 'Pacote mensal — ' || c.sessions_per_month || ' sessões — ' || to_char(p_month, 'MM/YYYY')
        else 'Pacote mensal — ' || to_char(p_month, 'MM/YYYY')
      end)
      || (case when v_pct is not null then ' — ' || trim(trailing '.' from trim(trailing '0' from v_pct::text)) || '% de desconto até ' || to_char(v_limite, 'DD/MM') else '' end),
      v_pct, v_limite
    )
    on conflict (contract_id, reference_month) where reference_month is not null do nothing
    returning id into v_inv;

    if v_inv is not null then
      v_created := v_created + 1;
      -- Boleto/PIX e link recorrente creditam ao gerar; cartão da clínica e pagamento direto, só ao confirmar o recebimento.
      if c.sessions_per_month is not null and c.payment_method in ('asaas_boleto_pix', 'link_recorrente') then
        insert into package_session_credits (clinic_id, patient_id, contract_id, invoice_id, sessions, valid_from, note)
        values (c.clinic_id, c.patient_id, c.id, v_inv, c.sessions_per_month, v_month, 'Pacote mensal ' || to_char(p_month, 'MM/YYYY'))
        on conflict do nothing;
      end if;
    end if;
  end loop;

  return v_created;
end;
$function$;

-- 6) Saldo inicial: um crédito do mês corrente por contrato de pacote ativo, editável por ajuste.
insert into package_session_credits (clinic_id, patient_id, contract_id, sessions, kind, valid_from, note)
select pc.clinic_id, pc.patient_id, pc.id, pc.sessions_per_month, 'ajuste',
       date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date, 'Saldo inicial'
from patient_contracts pc
where pc.status = 'ativo' and pc.billing_mode = 'pacote' and pc.plan_type = 'particular' and pc.sessions_per_month > 0
  and not exists (select 1 from package_session_credits x where x.contract_id = pc.id);
