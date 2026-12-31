-- Percentual aproximado de tributos do Simples Nacional (pTotTribSN da DPS). ME/EPP é obrigada a informar:
-- sem ele a Receita recusa a nota (E0712). Quem informa é o contador, em Configurações > Nota Fiscal.
alter table nfse_config
  add column if not exists aliquota_simples numeric(4, 2)
  check (aliquota_simples > 0);
