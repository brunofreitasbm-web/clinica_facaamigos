-- Desempenho (onda 3 da auditoria).
-- 1) Funções STABLE sem argumento dentro de (select ...): o Postgres avalia uma vez por consulta, não por linha.
--    Não muda quem vê o quê. Ensaiado em produção (transação desfeita): mesmas linhas por papel.
do $do$
declare
  p record;
  q text;
  c text;
  unwrap constant text := '\( SELECT (current_clinic_id|app_current_role|auth\.uid)\(\) AS \w+\)';
  fn constant text := '(current_clinic_id|app_current_role|auth\.uid)\(\)';
begin
  set local lock_timeout = '5s';
  for p in
    select tablename, policyname, qual, with_check from pg_policies
    where schemaname = 'public'
      and (tablename = 'push_subscriptions'
           or coalesce(qual, '') || coalesce(with_check, '') ~ '(current_clinic_id|app_current_role)\(\)')
      -- só as que ainda têm chamada fora de (select ...)
      and regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''), unwrap, '', 'g') ~ fn
  loop
    q := regexp_replace(regexp_replace(p.qual, unwrap, '\1()', 'g'), fn, '(select \1())', 'g');
    c := regexp_replace(regexp_replace(p.with_check, unwrap, '\1()', 'g'), fn, '(select \1())', 'g');
    execute format('alter policy %I on public.%I', p.policyname, p.tablename)
      || coalesce(' using (' || q || ')', '')
      || coalesce(' with check (' || c || ')', '');
  end loop;
end $do$;

-- 2) Índices para os filtros por data.
create index if not exists idx_messages_sent_at on public.messages (sent_at desc);
create index if not exists idx_appointments_starts_at on public.appointments (starts_at);

-- 3) Duplicados (cobertos por outro índice idêntico ou com o mesmo prefixo).
drop index if exists public.idx_chatbot_sessions_phone;           -- chatbot_sessions_phone_number_key
drop index if exists public.idx_socially_savvy_assessments_patient; -- ..._patient_id_round_key
drop index if exists public.messages_conversation_id_idx;         -- idx_messages_conversation_sent_at
