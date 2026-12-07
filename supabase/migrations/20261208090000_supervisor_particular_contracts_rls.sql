-- Libera Contratos Particulares (patient_contracts, contract_invoices e nfse_docs)
-- também para o papel 'supervisor', que passa a operar /supervisao/contratos.

drop policy if exists patient_contracts_read on patient_contracts;
drop policy if exists patient_contracts_write on patient_contracts;
drop policy if exists patient_contracts_update on patient_contracts;
drop policy if exists patient_contracts_delete on patient_contracts;

create policy patient_contracts_read on patient_contracts
  for select using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'));

create policy patient_contracts_write on patient_contracts
  for insert with check (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'));

create policy patient_contracts_update on patient_contracts
  for update using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'));

create policy patient_contracts_delete on patient_contracts
  for delete using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'));

drop policy if exists contract_invoices_read on contract_invoices;
drop policy if exists contract_invoices_write on contract_invoices;
drop policy if exists contract_invoices_update on contract_invoices;

create policy contract_invoices_read on contract_invoices
  for select using (
    app_current_role() in ('gestor', 'supervisor')
    and contract_id in (select id from patient_contracts where clinic_id = current_clinic_id())
  );

create policy contract_invoices_write on contract_invoices
  for insert with check (
    app_current_role() in ('gestor', 'supervisor')
    and contract_id in (select id from patient_contracts where clinic_id = current_clinic_id())
  );

create policy contract_invoices_update on contract_invoices
  for update using (
    app_current_role() in ('gestor', 'supervisor')
    and contract_id in (select id from patient_contracts where clinic_id = current_clinic_id())
  );

drop policy if exists nfse_docs_gestor on nfse_docs;

create policy nfse_docs_gestor on nfse_docs for all to authenticated
  using (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'))
  with check (clinic_id = current_clinic_id() and app_current_role() in ('gestor', 'supervisor'));
