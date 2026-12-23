-- Complementos da "Atualização cadastral": aviso à recepção quando alergia ou medicação mudam, aceite
-- específico para dados de saúde, cópia do endereço para irmãos e convite por e-mail.

alter table patients add column if not exists family_health_review_at timestamptz;
comment on column patients.family_health_review_at is
  'Família mudou alergia ou medicação e a recepção ainda não marcou como conferido.';
create index if not exists patients_family_health_review_idx
  on patients (family_health_review_at) where family_health_review_at is not null;

alter table guardians add column if not exists health_consent_at timestamptz;
alter table guardians add column if not exists registration_invited_at timestamptz;

-- Carimbos de login e de convite não entram no histórico.
drop trigger if exists trg_audit_guardians_update on guardians;
create trigger trg_audit_guardians_update after update on guardians
  for each row
  when ((to_jsonb(old) - 'portal_last_login_at' - 'registration_invited_at')
        is distinct from (to_jsonb(new) - 'portal_last_login_at' - 'registration_invited_at'))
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
  v_old text;
  v_review boolean := false;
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

  select * into v_patient from patients where id = p_patient_id for update;

  foreach v_field in array array['medication', 'allergies', 'comorbidities'] loop
    v_value := left(nullif(btrim(p_data->>v_field), ''), 500);
    v_old := nullif(btrim(to_jsonb(v_patient)->>v_field), '');
    if v_value is not null and v_value is distinct from v_old then
      v_informed := v_informed || jsonb_build_object(v_field, jsonb_build_object('at', now(), 'value', v_value));
      -- "Não tem" num campo que estava vazio não muda conduta: não avisa.
      if v_field in ('medication', 'allergies') and not (v_old is null and v_value = 'Não tem') then
        v_review := true;
      end if;
    end if;
  end loop;

  if v_informed <> '{}'::jsonb
     and coalesce(p_data->>'health_consent', '') <> 'true'
     and not exists (select 1 from guardians where profile_id = auth.uid() and health_consent_at is not null) then
    raise exception 'consentimento_saude';
  end if;

  -- O mesmo responsável tem uma ficha por filho: contato, documentos e aceite valem em todas.
  -- CPF e RG só entram onde estão vazios.
  update guardians set
    email = coalesce(v_email, email),
    cpf = coalesce(nullif(btrim(cpf), ''), v_cpf),
    rg = coalesce(nullif(btrim(rg), ''), v_rg),
    health_consent_at = case
      when p_data->>'health_consent' = 'true' then coalesce(health_consent_at, now())
      else health_consent_at
    end
  where profile_id = auth.uid()
    and (
      (v_email is not null and email is distinct from v_email)
      or (v_cpf is not null and coalesce(btrim(cpf), '') = '')
      or (v_rg is not null and coalesce(btrim(rg), '') = '')
      or (p_data->>'health_consent' = 'true' and health_consent_at is null)
    );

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
    family_informed = family_informed || v_informed,
    family_health_review_at = case when v_review then now() else family_health_review_at end
  where id = p_patient_id;

  -- Irmãos: só quando a família deixou a caixa marcada e o endereço desta criança tem rua.
  if p_data->>'apply_address_to_siblings' = 'true' then
    update patients s set
      address_cep = c.address_cep,
      address_logradouro = c.address_logradouro,
      address_numero = c.address_numero,
      address_complemento = c.address_complemento,
      address_bairro = c.address_bairro,
      address_cidade = c.address_cidade,
      address_uf = c.address_uf
    from patients c
    where c.id = p_patient_id
      and coalesce(btrim(c.address_logradouro), '') <> ''
      and s.id <> c.id
      and has_patient_access(s.id, array['responsavel'])
      and exists (
        select 1 from guardians g
        where g.patient_id = s.id and g.profile_id = auth.uid() and g.lgpd_consent_at is not null
      )
      and (s.address_cep, s.address_logradouro, s.address_numero, s.address_complemento, s.address_bairro, s.address_cidade, s.address_uf)
        is distinct from
          (c.address_cep, c.address_logradouro, c.address_numero, c.address_complemento, c.address_bairro, c.address_cidade, c.address_uf);
  end if;
end;
$$;
