-- Pagamento recorrente por link: uma assinatura mensal no Asaas ("perguntar ao cliente": a família escolhe
-- cartão ou PIX Automático na tela segura do Asaas). Só colunas novas e regras de CHECK mais largas; nada some.
alter table patient_contracts add column if not exists asaas_subscription_id text;
create index if not exists patient_contracts_asaas_subscription_idx on patient_contracts (asaas_subscription_id) where asaas_subscription_id is not null;

alter table payment_consents drop constraint if exists payment_consents_method_check;
alter table payment_consents add constraint payment_consents_method_check check (method in ('pix_automatico', 'cartao_recorrente', 'assinatura'));
alter table payment_consents drop constraint if exists payment_consents_channel_check;
alter table payment_consents add constraint payment_consents_channel_check check (channel in ('email', 'whatsapp', 'link'));
