-- Portal da Família: faturas abertas do filho com PIX e boleto.
-- Função security definer em vez de policy em contract_invoices: a policy é por linha e deixaria o
-- responsável ler colunas internas (ex.: asaas_error). Devolve só o que a tela mostra, e só do filho vinculado.
create or replace function family_open_invoices(p_patient_id uuid)
returns table (
  id uuid,
  due_date date,
  amount numeric,
  status text,
  description text,
  invoice_url text,
  boleto_url text,
  pix_code text
)
language plpgsql security definer set search_path = public as $$
begin
  if not has_patient_access(p_patient_id, array['responsavel']) then
    raise exception 'access denied';
  end if;

  return query
    select i.id, i.due_date, i.amount, i.status::text, i.description, i.invoice_url, i.boleto_url, i.pix_code
    from contract_invoices i
    join patient_contracts c on c.id = i.contract_id
    where c.patient_id = p_patient_id
      and c.plan_type = 'particular'
      and i.status in ('pendente', 'atrasado')
      and i.asaas_payment_id is not null
    order by i.due_date
    limit 12;
end;
$$;

revoke all on function family_open_invoices(uuid) from public;
grant execute on function family_open_invoices(uuid) to authenticated;
