-- Arte enviada pelo bot (valores particulares). Público porque o Twilio baixa a
-- imagem pela URL, sem credencial; não guarda nada de paciente. Sem policies:
-- só o service-role grava (app/recepcao/atendimento/chatbot/settings-actions.ts).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chatbot-assets', 'chatbot-assets', true, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;
