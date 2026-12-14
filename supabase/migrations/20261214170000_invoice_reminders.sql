-- Régua de avisos de cobrança: um registro por (fatura, tipo de aviso). O índice único garante
-- que o mesmo aviso nunca sai duas vezes, mesmo com cron e botão ao mesmo tempo.
create table if not exists invoice_reminders (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references contract_invoices(id) on delete cascade,
  kind text not null check (kind in ('emitida', 'd-3', 'd+1', 'd+7_escalar')),
  channel text not null default 'whatsapp' check (channel in ('whatsapp', 'equipe')),
  status text not null check (status in ('enviado', 'falhou', 'sem_telefone')),
  error text,
  attempted_at timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (invoice_id, kind)
);
alter table invoice_reminders enable row level security;
revoke all on invoice_reminders from anon, authenticated;

create index if not exists invoice_reminders_invoice_idx on invoice_reminders (invoice_id);

-- Fila "Cobrar hoje": faturas abertas de particular, por vencimento.
create index if not exists contract_invoices_open_due_idx
  on contract_invoices (due_date) where status in ('pendente', 'atrasado');
