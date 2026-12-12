-- Dados fiscais da emissão de NFS-e, preenchidos pelo gestor em Configurações > Nota Fiscal.
-- O certificado A1 e a senha ficam cifrados pela aplicação; só o servidor (service_role) lê a tabela.
create table nfse_config (
  clinic_id uuid primary key references clinics(id),
  codigo_servico text not null check (codigo_servico ~ '^\d{6}$'),
  opcao_simples text not null check (opcao_simples in ('1', '3')),
  municipio_ibge text not null check (municipio_ibge ~ '^\d{7}$'),
  serie text not null check (serie ~ '^\d{1,5}$'),
  certificado_cifrado text not null,
  certificado_titular text not null,
  certificado_validade date not null,
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);

alter table nfse_config enable row level security;
revoke all on nfse_config from anon, authenticated;
