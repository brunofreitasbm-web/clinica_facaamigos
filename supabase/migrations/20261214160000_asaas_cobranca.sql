-- Cobrança por boleto/PIX dos planos particulares via Asaas.
-- A chave de API fica cifrada (mesma cifra da NFS-e) e só o servidor (service_role) lê a tabela.
create table if not exists asaas_config (
  clinic_id uuid primary key references clinics(id),
  api_key_cifrada text not null,
  ambiente text not null default 'SANDBOX' check (ambiente in ('SANDBOX', 'PRODUCAO')),
  webhook_token text not null,
  multa_pct numeric(5,2) not null default 2 check (multa_pct between 0 and 2),
  juros_mes_pct numeric(5,2) not null default 1 check (juros_mes_pct between 0 and 1),
  conta_nome text,
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);
alter table asaas_config enable row level security;
revoke all on asaas_config from anon, authenticated;

alter table patients add column if not exists asaas_customer_id text;

alter table contract_invoices
  add column if not exists asaas_payment_id text,
  add column if not exists asaas_status text,
  add column if not exists invoice_url text,
  add column if not exists asaas_error text,
  -- sessão avulsa que originou a cobrança: impede cobrar duas vezes a mesma sessão
  add column if not exists appointment_id uuid references appointments(id) on delete set null;

create unique index if not exists contract_invoices_asaas_payment_uq
  on contract_invoices (asaas_payment_id) where asaas_payment_id is not null;
create unique index if not exists contract_invoices_appointment_uq
  on contract_invoices (appointment_id) where appointment_id is not null;

-- Emite os boletos pendentes e concilia pagamentos a cada 15 min (/api/asaas/tick).
do $$
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron indisponível — agende /api/asaas/tick manualmente.';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'asaas_tick';
  perform cron.schedule(
    'asaas_tick',
    '*/15 * * * *',
    $cmd$
      select net.http_post(
        url := 'https://sistema.institutofacaamigos.com.br/api/asaas/tick',
        headers := jsonb_build_object(
          'content-type', 'application/json',
          'x-cron-secret', coalesce(
            (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'),
            ''
          )
        ),
        body := '{}'::jsonb
      );
    $cmd$
  );
exception when others then
  raise notice 'não foi possível agendar asaas_tick: %', sqlerrm;
end;
$$;
