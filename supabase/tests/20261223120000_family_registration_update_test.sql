-- "Atualização cadastral": a família grava só os campos permitidos e só do próprio filho.
begin;
select plan(6);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000090', 'responsavel.cadastro@test.local') on conflict do nothing;
insert into clinics (id, name) values ('c0000000-0000-0000-0000-000000000001', 'Clínica Teste') on conflict do nothing;
insert into profiles (id, clinic_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000090', 'c0000000-0000-0000-0000-000000000001', 'responsavel', 'Responsável Cadastro')
  on conflict (id) do update set role = 'responsavel';
insert into patients (id, clinic_id, full_name, birth_date, status, cid) values
  ('d0000000-0000-0000-0000-000000000090', 'c0000000-0000-0000-0000-000000000001', 'Filho', '2018-01-01', 'ativo', 'F84'),
  ('d0000000-0000-0000-0000-000000000091', 'c0000000-0000-0000-0000-000000000001', 'Outro', '2018-01-01', 'ativo', null);
insert into guardians (patient_id, profile_id, full_name, phone, cpf, lgpd_consent_at) values
  ('d0000000-0000-0000-0000-000000000090', 'a0000000-0000-0000-0000-000000000090', 'Resp', '91988887777', '11144477735', now());
insert into patient_access (patient_id, profile_id, access_type) values
  ('d0000000-0000-0000-0000-000000000090', 'a0000000-0000-0000-0000-000000000090', 'responsavel');

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000090"}';
select family_update_registration('d0000000-0000-0000-0000-000000000090',
  '{"email":"mae@exemplo.com","cpf":"52998224725","allergies":"Leite","cid":"Z00","phone":"00"}');
select throws_ok(
  $$select family_update_registration('d0000000-0000-0000-0000-000000000091', '{"medication":"x"}')$$,
  'sem acesso a este paciente');
reset role;

select is((select email from guardians where patient_id = 'd0000000-0000-0000-0000-000000000090'), 'mae@exemplo.com', 'grava o e-mail');
select is((select cpf from guardians where patient_id = 'd0000000-0000-0000-0000-000000000090'), '11144477735', 'não sobrescreve CPF');
select is((select phone from guardians where patient_id = 'd0000000-0000-0000-0000-000000000090'), '91988887777', 'não muda telefone');
select is((select cid from patients where id = 'd0000000-0000-0000-0000-000000000090'), 'F84', 'não muda CID');
select is((select actor_id from audit_log where table_name = 'guardians' and action = 'UPDATE' order by at desc limit 1),
  'a0000000-0000-0000-0000-000000000090'::uuid, 'histórico registra o autor');

select * from finish();
rollback;
