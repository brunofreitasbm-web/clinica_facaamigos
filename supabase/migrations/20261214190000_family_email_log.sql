-- Sequência de e-mails que ensina a família a pagar (Asaas). Um registro por (paciente, passo):
-- o índice único impede o mesmo e-mail de sair duas vezes.
create table if not exists family_email_log (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  step text not null check (step in ('como_pagar', 'onde_ver', 'seguranca')),
  sent_at timestamptz not null default now(),
  unique (patient_id, step)
);
alter table family_email_log enable row level security;
revoke all on family_email_log from anon, authenticated;
