-- NFS-e das mensalidades particulares. Uma nota por fatura e ambiente; o número da DPS nasce com a linha
-- e é reaproveitado no reenvio, para a mesma fatura nunca virar duas notas.
create table nfse_docs (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id),
  invoice_id uuid not null references contract_invoices(id),
  numero_dps bigint generated always as identity,
  ambiente text not null check (ambiente in ('HOMOLOGACAO', 'PRODUCAO')),
  status text not null default 'enviando' check (status in ('enviando', 'autorizada', 'rejeitada')),
  chave_acesso text,
  nfse_numero text,
  xml text,
  erro text,
  created_by uuid default auth.uid() references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (invoice_id, ambiente)
);

alter table nfse_docs enable row level security;
revoke all on nfse_docs from anon, authenticated;
grant select, insert on nfse_docs to authenticated;
grant update (status, chave_acesso, nfse_numero, xml, erro, updated_at) on nfse_docs to authenticated;

create policy nfse_docs_gestor on nfse_docs for all to authenticated
  using (clinic_id = current_clinic_id() and app_current_role() = 'gestor')
  with check (clinic_id = current_clinic_id() and app_current_role() = 'gestor');
