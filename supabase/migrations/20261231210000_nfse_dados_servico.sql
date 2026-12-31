-- Dados do serviço iguais aos da nota emitida pelo portal em 31/12/2026: código municipal, NBS e descrição.
-- Opcionais: sem eles a nota sai como antes.
alter table nfse_config
  add column if not exists codigo_municipal text check (codigo_municipal ~ '^\d{3}$'),
  add column if not exists codigo_nbs text check (codigo_nbs ~ '^\d{9}$'),
  add column if not exists descricao_servico text check (length(descricao_servico) between 1 and 255);
