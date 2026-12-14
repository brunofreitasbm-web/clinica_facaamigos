-- Fase 1 do Portal da Família: assunto, roteamento ao supervisor, anexo e status de leitura pela família no chat interno.

alter table messages
  add column if not exists subject text,
  add column if not exists assigned_supervisor_id uuid references profiles(id) on delete set null,
  add column if not exists attachment_storage_path text,
  add column if not exists attachment_mime_type text,
  add column if not exists family_read_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'messages_portal_subject_check'
  ) then
    alter table messages
      add constraint messages_portal_subject_check
      check (subject is null or subject in ('duvida_clinica', 'agenda', 'relatorio', 'financeiro', 'outro'));
  end if;
end $$;

create index if not exists idx_messages_portal_assigned
  on messages (assigned_supervisor_id, read_at)
  where channel = 'portal' and direction = 'inbound';

create index if not exists idx_messages_portal_family_unread
  on messages (patient_id, family_read_at)
  where channel = 'portal' and direction = 'outbound';

-- Marca mensagens outbound do canal portal como lidas pela família sem abrir UPDATE amplo na tabela messages.
create or replace function mark_family_portal_messages_read(p_patient_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not has_patient_access(p_patient_id, array['responsavel']) then
    raise exception 'access denied';
  end if;

  update messages
     set family_read_at = now()
   where patient_id = p_patient_id
     and channel = 'portal'
     and direction = 'outbound'
     and sender_type <> 'bot'
     and template_key is distinct from 'relatorio_solicitado'
     and family_read_at is null;
end;
$$;

revoke execute on function mark_family_portal_messages_read(uuid) from public, anon;
grant execute on function mark_family_portal_messages_read(uuid) to authenticated;
