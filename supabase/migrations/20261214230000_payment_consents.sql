-- Aceite de pagamento recorrente (PIX Automático / cartão recorrente) por link único enviado por e-mail ou WhatsApp.
-- Só o hash do link fica guardado. Desligado por padrão: asaas_cobranca.aceite_recorrente_ativo.
alter table asaas_cobranca add column if not exists aceite_recorrente_ativo boolean not null default false;

create table if not exists payment_consents (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references patient_contracts(id) on delete cascade,
  guardian_id uuid references guardians(id) on delete set null,
  method text not null check (method in ('pix_automatico', 'cartao_recorrente')),
  token_hash text not null unique,
  channel text not null check (channel in ('email', 'whatsapp')),
  status text not null default 'enviado' check (status in ('enviado', 'aceito', 'expirado', 'cancelado')),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_ip text,
  accepted_user_agent text,
  asaas_ref text,
  created_at timestamptz not null default now()
);
-- No máximo um pedido aberto por contrato e forma: reenviar cancela o anterior em vez de acumular links válidos.
create unique index if not exists payment_consents_aberto_idx on payment_consents (contract_id, method) where status = 'enviado';
alter table payment_consents enable row level security;
revoke all on payment_consents from anon, authenticated;
