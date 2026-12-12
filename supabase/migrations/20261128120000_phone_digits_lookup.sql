-- Telefone normalizado (só dígitos, sem DDI 55) em guardians e profiles, indexado.
--
-- Por quê: o login da família (app/login/otp-actions.ts) é uma ação pública e achava o responsável
-- lendo TODA a tabela guardians (e, sem acerto, todos os profiles de responsável) para comparar o
-- telefone em JavaScript. O custo crescia com a base. Com a coluna abaixo a busca vira
-- `.eq("phone_digits", digits)` num índice.
--
-- Mesma regra de normalizeDigits (lib/family-otp-pure.ts), que continua sendo a fonte da regra no
-- código: remove tudo que não é dígito 0-9 e tira o DDI 55 quando sobram 12 ou 13 dígitos. Vazio vira
-- NULL (fora do índice). NÃO é a normalize_br_phone_key (20260920000000), que também corta o 9 do
-- celular para casar com o E.164 das conversas: são chaves diferentes, não reaproveitar.
-- A paridade das duas é conferida por tests/phone-digits-sql.test.ts e supabase/tests/031_phone_digits_test.sql.
--
-- Coluna GERADA (stored) em vez de trigger: o banco mantém sozinho em insert/update de `phone`,
-- ninguém consegue gravar um valor divergente e o backfill é o próprio ADD COLUMN, que recalcula as
-- linhas existentes. Idempotente (if not exists). Atenção operacional: ADD COLUMN de coluna gerada
-- reescreve a tabela com lock exclusivo; guardians e profiles são pequenas, então dura instantes.
-- Para alterar a regra depois é preciso dropar a coluna, recriar a função e a coluna (a função fica
-- presa à coluna pela dependência).

create or replace function family_phone_digits(p_phone text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select nullif(
    case
      when d like '55%' and length(d) in (12, 13) then substr(d, 3)
      else d
    end,
    ''
  )
  from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as d) s
$$;

alter table guardians
  add column if not exists phone_digits text
  generated always as (family_phone_digits(phone)) stored;

alter table profiles
  add column if not exists phone_digits text
  generated always as (family_phone_digits(phone)) stored;

create index if not exists idx_guardians_phone_digits
  on guardians (phone_digits)
  where phone_digits is not null;

-- Só responsáveis: é o único filtro que a busca do login usa.
create index if not exists idx_profiles_responsavel_phone_digits
  on profiles (phone_digits)
  where role = 'responsavel' and phone_digits is not null;
