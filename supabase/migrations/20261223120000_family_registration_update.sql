-- "Atualização cadastral" da família (/familia/atualizacao-cadastral).
-- A família não tem policy de escrita em patients/guardians (RLS não restringe colunas): toda gravação passa
-- por family_update_registration, que confere o vínculo e só toca nas colunas permitidas. Nome, telefone,
-- data de nascimento, CID, suporte, queixa e convênio não passam por aqui.
-- Manter a lista de campos igual à de lib/family-registration-pure.ts.

alter table patients add column if not exists family_informed jsonb not null default '{}'::jsonb;
comment on column patients.family_informed is
  'Saúde declarada pela família: {campo: {at, value}}. A marca vale enquanto a coluna tiver o mesmo valor.';

alter table guardians add column if not exists portal_last_login_at timestamptz;

-- Histórico de alterações do responsável (patients já tem trg_audit_patients). O carimbo de login não conta.
drop trigger if exists trg_audit_guardians on guardians;
create trigger trg_audit_guardians after insert or delete on guardians
  for each row execute function fn_audit_log();
drop trigger if exists trg_audit_guardians_update on guardians;
create trigger trg_audit_guardians_update after update on guardians
  for each row
  when ((to_jsonb(old) - 'portal_last_login_at') is distinct from (to_jsonb(new) - 'portal_last_login_at'))
  execute function fn_audit_log();

create or replace function family_update_registration(p_patient_id uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(nullif(btrim(p_data->>'email'), ''));
  v_cpf text := nullif(regexp_replace(coalesce(p_data->>'cpf', ''), '\D', '', 'g'), '');
  v_rg text := nullif(btrim(p_data->>'rg'), '');
  v_cep text := nullif(btrim(p_data->>'address_cep'), '');
  v_uf text := upper(nullif(btrim(p_data->>'address_uf'), ''));
  v_informed jsonb := '{}'::jsonb;
  v_patient patients%rowtype;
  v_field text;
  v_value text;
begin
  if not coalesce(has_patient_access(p_patient_id, array['responsavel']), false)
     or not exists (
       select 1 from guardians
       where patient_id = p_patient_id and profile_id = auth.uid() and lgpd_consent_at is not null
     ) then
    raise exception 'sem acesso a este paciente';
  end if;
  if v_email is not null and (v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or v_email like '%@familia.clinica.local') then
    raise exception 'e-mail invalido';
  end if;
  if v_cpf is not null and length(v_cpf) <> 11 then
    raise exception 'cpf invalido';
  end if;

  -- O mesmo responsável tem uma ficha por filho: contato e documentos valem em todas.
  -- CPF e RG só entram onde estão vazios.
  update guardians set
    email = coalesce(v_email, email),
    cpf = coalesce(nullif(btrim(cpf), ''), v_cpf),
    rg = coalesce(nullif(btrim(rg), ''), v_rg)
  where profile_id = auth.uid()
    and (
      (v_email is not null and email is distinct from v_email)
      or (v_cpf is not null and coalesce(btrim(cpf), '') = '')
      or (v_rg is not null and coalesce(btrim(rg), '') = '')
    );

  select * into v_patient from patients where id = p_patient_id for update;

  foreach v_field in array array['medication', 'allergies', 'comorbidities'] loop
    v_value := left(nullif(btrim(p_data->>v_field), ''), 500);
    if v_value is not null and v_value is distinct from (to_jsonb(v_patient)->>v_field) then
      v_informed := v_informed || jsonb_build_object(v_field, jsonb_build_object('at', now(), 'value', v_value));
    end if;
  end loop;

  update patients set
    address_cep = coalesce(v_cep, address_cep),
    address_logradouro = coalesce(nullif(btrim(p_data->>'address_logradouro'), ''), address_logradouro),
    address_numero = coalesce(nullif(btrim(p_data->>'address_numero'), ''), address_numero),
    address_complemento = coalesce(nullif(btrim(p_data->>'address_complemento'), ''), address_complemento),
    address_bairro = coalesce(nullif(btrim(p_data->>'address_bairro'), ''), address_bairro),
    address_cidade = coalesce(nullif(btrim(p_data->>'address_cidade'), ''), address_cidade),
    address_uf = coalesce(v_uf, address_uf),
    medication = coalesce(v_informed->'medication'->>'value', medication),
    allergies = coalesce(v_informed->'allergies'->>'value', allergies),
    comorbidities = coalesce(v_informed->'comorbidities'->>'value', comorbidities),
    family_informed = family_informed || v_informed
  where id = p_patient_id;
end;
$$;

revoke all on function family_update_registration(uuid, jsonb) from public, anon;
grant execute on function family_update_registration(uuid, jsonb) to authenticated, service_role;
