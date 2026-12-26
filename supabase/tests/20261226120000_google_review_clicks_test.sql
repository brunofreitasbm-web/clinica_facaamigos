-- Convite de avaliação no Google: cada responsável só registra e só enxerga o próprio clique.
begin;
select plan(3);

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000095', 'google.a@test.local'),
  ('a0000000-0000-0000-0000-000000000096', 'google.b@test.local') on conflict do nothing;
insert into clinics (id, name) values ('c0000000-0000-0000-0000-000000000001', 'Clínica Teste') on conflict do nothing;
insert into profiles (id, clinic_id, role, full_name) values
  ('a0000000-0000-0000-0000-000000000095', 'c0000000-0000-0000-0000-000000000001', 'responsavel', 'Resp A'),
  ('a0000000-0000-0000-0000-000000000096', 'c0000000-0000-0000-0000-000000000001', 'responsavel', 'Resp B')
  on conflict (id) do update set role = 'responsavel';

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000095"}';
insert into google_review_clicks (profile_id) values ('a0000000-0000-0000-0000-000000000095') on conflict do nothing;
insert into google_review_clicks (profile_id) values ('a0000000-0000-0000-0000-000000000095') on conflict do nothing;
select is((select count(*)::int from google_review_clicks), 1, 'clicar de novo não duplica');
select throws_ok(
  $$insert into google_review_clicks (profile_id) values ('a0000000-0000-0000-0000-000000000096')$$,
  '42501', null, 'não registra clique por outra pessoa');

set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000096"}';
select is((select count(*)::int from google_review_clicks), 0, 'não enxerga o clique de outra família');

reset role;
select * from finish();
rollback;
