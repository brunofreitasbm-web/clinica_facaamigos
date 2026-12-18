-- Lista de espera das famílias que chegam pelo WhatsApp com a agenda do convênio
-- fechada (hoje: IASEP até 04/01/2027). Distinta de waitlist_entries, que é de
-- PACIENTES já cadastrados esperando vaga de especialidade: aqui a família
-- ainda é um contato (lead), sem patient_id.
--
-- Quem grava é o bot (service role, ignora RLS). A recepção lê e atualiza a
-- situação em /recepcao/lista-espera.

create table if not exists whatsapp_waitlist (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  conversation_id uuid references twilio_conversations(id) on delete set null,
  phone_e164 text not null,
  plan_label text not null default 'IASEP',
  -- O que a família escreveu (nome, idade, terapia), sem interpretação.
  details text not null,
  status text not null default 'aguardando' check (status in ('aguardando', 'chamado', 'desistiu')),
  resolved_at timestamptz,
  resolved_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Um telefone fica uma vez só na espera por plano (regra de não duplicar processo).
create unique index if not exists whatsapp_waitlist_one_waiting_idx
  on whatsapp_waitlist (clinic_id, phone_e164, plan_label)
  where status = 'aguardando';

-- Consulta da tela: aguardando, por ordem de chegada.
create index if not exists whatsapp_waitlist_clinic_status_idx
  on whatsapp_waitlist (clinic_id, status, created_at);

create index if not exists idx_whatsapp_waitlist_conversation_id on whatsapp_waitlist (conversation_id);
create index if not exists idx_whatsapp_waitlist_resolved_by on whatsapp_waitlist (resolved_by);

alter table whatsapp_waitlist enable row level security;

create policy whatsapp_waitlist_read on whatsapp_waitlist
  for select using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor', 'recepcao'));

create policy whatsapp_waitlist_update on whatsapp_waitlist
  for update using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor', 'recepcao'))
  with check (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor', 'recepcao'));
