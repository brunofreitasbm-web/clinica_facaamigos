-- Cobrança no portal pelo número da guia impressa, mesmo quando a guia ainda não está no CRM.
-- O pedido de cobrança (portal = 'conecta_iasep_cobranca') pode ficar sem contato e sem guia do
-- CRM: o robô acha a guia no portal pelo número digitado (payload.typed_number). Os demais
-- pedidos continuam presos a um contato OU a uma guia. Só o servidor (service role) cria cobranças.
alter table portal_robot_jobs drop constraint portal_robot_jobs_one_target;
alter table portal_robot_jobs add constraint portal_robot_jobs_one_target
  check (
    num_nonnulls(draft_id, authorization_id) = 1
    or (portal = 'conecta_iasep_cobranca' and draft_id is null and authorization_id is null)
  );

-- Um pedido de cobrança aberto por número digitado (dois cliques não viram duas cobranças).
create unique index if not exists portal_robot_jobs_one_open_billing_number on portal_robot_jobs (clinic_id, (payload ->> 'typed_number'))
  where portal = 'conecta_iasep_cobranca'
    and payload ? 'typed_number'
    and status in ('na_fila', 'em_andamento', 'aguardando_confirmacao', 'confirmado');
