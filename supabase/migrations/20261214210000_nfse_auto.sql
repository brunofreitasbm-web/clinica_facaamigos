-- Emissão automática da NFS-e quando a fatura particular é paga (desligada por padrão; o gestor liga em
-- Configurações > Nota Fiscal). Cada fatura é tentada uma única vez pelo automático: o resultado, bom ou ruim,
-- fica registrado, e nova tentativa é pelo botão da supervisão.
alter table nfse_config add column if not exists emitir_automatico boolean not null default false;

alter table contract_invoices
  add column if not exists nfse_auto_tentada_em timestamptz,
  add column if not exists nfse_auto_error text;

create index if not exists contract_invoices_nfse_auto_idx
  on contract_invoices (paid_at) where status = 'pago' and nfse_auto_tentada_em is null;
