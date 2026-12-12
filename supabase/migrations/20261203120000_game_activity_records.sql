-- ATENÇÃO: aplicar à mão, primeiro em ambiente de teste. Não aplicar direto em produção.
--
-- Atividade complementar de jogos (plataforma de jogos `interativa`).
-- Contrato: interativa/docs/integracao-contrato.md. Rotas: app/api/jogos/lookup e
-- app/api/jogos/registro (service role, HMAC). Tela: /terapeuta/paciente/[id]/jogos.
--
-- NÃO é avaliação: não toca em protocol_assessments, session_notes, metas nem relatórios.
-- Tabela SOMENTE ACRÉSCIMO: sem policy nem grant de update/delete, e a escrita pelo login
-- da clínica é impossível (só a rota assinada, com service role, insere).
-- Não guarda CPF nem nome de responsável. Responsável (portal da família) NÃO lê.

create table game_activity_records (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  patient_id uuid not null references patients(id),
  therapist_id uuid references profiles(id),
  therapist_name_snapshot text not null,
  game_key text not null,
  game_name_snapshot text not null,
  level int check (level is null or level between 0 and 2),
  played_at timestamptz not null,
  score int not null check (score between 0 and 100000),
  duration_s int check (duration_s is null or duration_s between 0 and 14400),
  plays int check (plays is null or plays >= 1),
  source text not null default 'plataforma_jogos',
  idempotency_key uuid not null unique,
  received_at timestamptz not null default now()
);

create index game_activity_records_patient_idx on game_activity_records (patient_id, played_at desc);
create index game_activity_records_clinic_idx on game_activity_records (clinic_id);

alter table game_activity_records enable row level security;

-- Leitura espelha playground_series_read: gestor/supervisor da clínica, e terapeuta
-- com acesso ao paciente. Nenhuma policy de insert/update/delete.
create policy game_activity_records_read on game_activity_records for select
  using (
    clinic_id = current_clinic_id()
    and (
      app_current_role() in ('gestor', 'supervisor')
      or (app_current_role() = 'terapeuta' and has_patient_access(patient_id, array['terapeuta']))
    )
  );

-- Defesa em profundidade: sem escrita para os papéis da API, e anônimo sem nada.
-- (service_role mantém o acesso e é quem grava, pela rota assinada.)
revoke all on game_activity_records from anon;
revoke insert, update, delete, truncate on game_activity_records from authenticated;

-- Auditoria como nas demais tabelas sensíveis. Só INSERT, pois a tabela não tem
-- update/delete. Pela rota (service role) auth.uid() é nulo; o registro fica com
-- actor_id nulo, igual a outras escritas feitas por rotas assinadas.
create trigger trg_audit_game_activity_records after insert on game_activity_records
  for each row execute function fn_audit_log();
