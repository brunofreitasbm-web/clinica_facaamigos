-- Publicações programadas no mural da família: biblioteca (family_broadcasts),
-- entregas por responsável e a função publish_due_family_broadcasts().
-- Cobre elegibilidade (login = termo aceito), dedup por responsável, um post por
-- criança, idempotência, isolamento entre clínicas e RLS só do gestor.
begin;
select plan(26);

insert into clinics (id, name) values
  ('c0000000-0000-0000-0000-0000000000a1', 'Clínica A'),
  ('c0000000-0000-0000-0000-0000000000b1', 'Clínica B'),
  ('c0000000-0000-0000-0000-0000000000c1', 'Clínica C sem autor');

insert into auth.users (id, email) values
  ('e0000000-0000-0000-0000-00000000a001', 'autor.a@test.local'),
  ('e0000000-0000-0000-0000-00000000a002', 'gestor.a@test.local'),
  ('e0000000-0000-0000-0000-00000000a003', 'recepcao.a@test.local'),
  ('e0000000-0000-0000-0000-00000000b001', 'autor.b@test.local'),
  ('e0000000-0000-0000-0000-00000000b002', 'gestor.b@test.local'),
  ('e0000000-0000-0000-0000-00000000c002', 'gestor.c@test.local'),
  ('e0000000-0000-0000-0000-000000000001', 'r1@test.local'),
  ('e0000000-0000-0000-0000-000000000002', 'r2@test.local'),
  ('e0000000-0000-0000-0000-000000000003', 'r3@test.local'),
  ('e0000000-0000-0000-0000-000000000004', 'r4@test.local'),
  ('e0000000-0000-0000-0000-000000000005', 'r5@test.local'),
  ('e0000000-0000-0000-0000-000000000006', 'r6@test.local');

insert into profiles (id, clinic_id, role, full_name, active) values
  ('e0000000-0000-0000-0000-00000000a001', 'c0000000-0000-0000-0000-0000000000a1', 'faturamento', 'Equipe FaçaAmigos', false),
  ('e0000000-0000-0000-0000-00000000a002', 'c0000000-0000-0000-0000-0000000000a1', 'gestor', 'Gestor A', true),
  ('e0000000-0000-0000-0000-00000000a003', 'c0000000-0000-0000-0000-0000000000a1', 'recepcao', 'Recepção A', true),
  ('e0000000-0000-0000-0000-00000000b001', 'c0000000-0000-0000-0000-0000000000b1', 'faturamento', 'Equipe B', false),
  ('e0000000-0000-0000-0000-00000000b002', 'c0000000-0000-0000-0000-0000000000b1', 'gestor', 'Gestor B', true),
  ('e0000000-0000-0000-0000-00000000c002', 'c0000000-0000-0000-0000-0000000000c1', 'gestor', 'Gestor C', true),
  ('e0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000a1', 'responsavel', 'R1 Dois Filhos', true),
  ('e0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-0000000000a1', 'responsavel', 'R2 Sem Termo', true),
  ('e0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-0000000000a1', 'responsavel', 'R3 Paciente Pausado', true),
  ('e0000000-0000-0000-0000-000000000004', 'c0000000-0000-0000-0000-0000000000a1', 'responsavel', 'R4 Mesma Criança', true),
  ('e0000000-0000-0000-0000-000000000005', 'c0000000-0000-0000-0000-0000000000a1', 'responsavel', 'R5 Mesma Criança', true),
  ('e0000000-0000-0000-0000-000000000006', 'c0000000-0000-0000-0000-0000000000b1', 'responsavel', 'R6 Clínica B', true);

update clinics set family_broadcast_author_id = 'e0000000-0000-0000-0000-00000000a001' where id = 'c0000000-0000-0000-0000-0000000000a1';
update clinics set family_broadcast_author_id = 'e0000000-0000-0000-0000-00000000b001' where id = 'c0000000-0000-0000-0000-0000000000b1';

insert into patients (id, clinic_id, full_name, birth_date, status) values
  ('d0000000-0000-0000-0000-0000000001a1', 'c0000000-0000-0000-0000-0000000000a1', 'Filho Mais Velho de R1', '2018-01-01', 'ativo'),
  ('d0000000-0000-0000-0000-0000000001b1', 'c0000000-0000-0000-0000-0000000000a1', 'Filho Novo de R1', '2020-01-01', 'ativo'),
  ('d0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-0000000000a1', 'Filho de R2', '2019-01-01', 'ativo'),
  ('d0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-0000000000a1', 'Filho de R3', '2019-01-01', 'pausado'),
  ('d0000000-0000-0000-0000-000000000004', 'c0000000-0000-0000-0000-0000000000a1', 'Filho de R4 e R5', '2019-01-01', 'ativo'),
  ('d0000000-0000-0000-0000-000000000006', 'c0000000-0000-0000-0000-0000000000b1', 'Filho de R6', '2019-01-01', 'ativo');

insert into guardians (patient_id, profile_id, full_name, phone, email, portal_enabled, lgpd_consent_at) values
  ('d0000000-0000-0000-0000-0000000001a1', 'e0000000-0000-0000-0000-000000000001', 'R1', '1', 'r1@test.local', true, now()),
  ('d0000000-0000-0000-0000-0000000001b1', 'e0000000-0000-0000-0000-000000000001', 'R1', '1', 'r1@test.local', true, now()),
  ('d0000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000002', 'R2', '2', 'r2@test.local', true, null),
  ('d0000000-0000-0000-0000-000000000003', 'e0000000-0000-0000-0000-000000000003', 'R3', '3', 'r3@test.local', true, now()),
  ('d0000000-0000-0000-0000-000000000004', 'e0000000-0000-0000-0000-000000000004', 'R4', '4', 'r4@test.local', true, now()),
  ('d0000000-0000-0000-0000-000000000004', 'e0000000-0000-0000-0000-000000000005', 'R5', '5', 'r5@test.local', true, now()),
  ('d0000000-0000-0000-0000-000000000006', 'e0000000-0000-0000-0000-000000000006', 'R6', '6', 'r6@test.local', true, now());

insert into patient_access (patient_id, profile_id, access_type, granted_at) values
  ('d0000000-0000-0000-0000-0000000001a1', 'e0000000-0000-0000-0000-000000000001', 'responsavel', now() - interval '60 days'),
  ('d0000000-0000-0000-0000-0000000001b1', 'e0000000-0000-0000-0000-000000000001', 'responsavel', now() - interval '10 days'),
  ('d0000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000002', 'responsavel', now()),
  ('d0000000-0000-0000-0000-000000000003', 'e0000000-0000-0000-0000-000000000003', 'responsavel', now()),
  ('d0000000-0000-0000-0000-000000000004', 'e0000000-0000-0000-0000-000000000004', 'responsavel', now()),
  ('d0000000-0000-0000-0000-000000000004', 'e0000000-0000-0000-0000-000000000005', 'responsavel', now()),
  ('d0000000-0000-0000-0000-000000000006', 'e0000000-0000-0000-0000-000000000006', 'responsavel', now());

insert into family_broadcasts (id, clinic_id, title, body, scheduled_for, created_by) values
  ('f0000000-0000-0000-0000-0000000000a1', 'c0000000-0000-0000-0000-0000000000a1', 'A vencida', 'Oi, {{responsavel}}!', now() - interval '1 hour', 'e0000000-0000-0000-0000-00000000a002'),
  ('f0000000-0000-0000-0000-0000000000a2', 'c0000000-0000-0000-0000-0000000000a1', 'A futura', 'Mais tarde', now() + interval '7 days', 'e0000000-0000-0000-0000-00000000a002'),
  ('f0000000-0000-0000-0000-0000000000b1', 'c0000000-0000-0000-0000-0000000000b1', 'B vencida', 'Olá B', now() - interval '1 hour', 'e0000000-0000-0000-0000-00000000b002'),
  ('f0000000-0000-0000-0000-0000000000c1', 'c0000000-0000-0000-0000-0000000000c1', 'C vencida sem autor', 'Olá C', now() - interval '1 hour', 'e0000000-0000-0000-0000-00000000c002');

select is(publish_due_family_broadcasts(), 4, 'primeira rodada cria 4 entregas (R1, R4, R5 e R6)');

select is(
  (select patient_id from family_broadcast_deliveries
    where broadcast_id = 'f0000000-0000-0000-0000-0000000000a1' and profile_id = 'e0000000-0000-0000-0000-000000000001'),
  'd0000000-0000-0000-0000-0000000001a1'::uuid,
  'responsável com dois filhos recebe na criança de vínculo mais antigo');

select is(
  (select count(*)::int from family_broadcast_deliveries
    where broadcast_id = 'f0000000-0000-0000-0000-0000000000a1' and profile_id = 'e0000000-0000-0000-0000-000000000001'),
  1, 'responsável com dois filhos tem uma entrega só');

select is(
  (select count(*)::int from feed_posts where patient_id = 'd0000000-0000-0000-0000-0000000001b1'),
  0, 'a outra criança de R1 não recebe post');

select is(
  (select count(distinct feed_post_id)::int from family_broadcast_deliveries
    where broadcast_id = 'f0000000-0000-0000-0000-0000000000a1' and profile_id in
      ('e0000000-0000-0000-0000-000000000004', 'e0000000-0000-0000-0000-000000000005')),
  1, 'dois responsáveis da mesma criança apontam para o mesmo post');

select is(
  (select count(*)::int from feed_posts where patient_id = 'd0000000-0000-0000-0000-000000000004'),
  1, 'a criança de R4 e R5 tem um post só');

select is(
  (select count(*)::int from family_broadcast_deliveries
    where profile_id in ('e0000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000003')),
  0, 'sem termo aceito ou com paciente pausado não recebe');

select is(
  (select count(*)::int from family_broadcast_deliveries
    where profile_id = 'e0000000-0000-0000-0000-000000000006' and broadcast_id = 'f0000000-0000-0000-0000-0000000000a1'),
  0, 'responsável da clínica B não recebe a campanha da clínica A');

select is(
  (select count(*)::int from family_broadcast_deliveries
    where profile_id = 'e0000000-0000-0000-0000-000000000006' and broadcast_id = 'f0000000-0000-0000-0000-0000000000b1'),
  1, 'responsável da clínica B recebe a campanha da própria clínica');

select is(
  (select body from feed_posts where patient_id = 'd0000000-0000-0000-0000-0000000001a1'),
  'Oi, família!', 'o texto do post troca {{responsavel}} por família');

select is(
  (select author_id from feed_posts where patient_id = 'd0000000-0000-0000-0000-0000000001a1'),
  'e0000000-0000-0000-0000-00000000a001'::uuid, 'o autor é o perfil dedicado da clínica');

select results_eq(
  $$ select id::text, status from family_broadcasts order by id $$,
  $$ values ('f0000000-0000-0000-0000-0000000000a1', 'publicada'),
            ('f0000000-0000-0000-0000-0000000000a2', 'agendada'),
            ('f0000000-0000-0000-0000-0000000000b1', 'publicada'),
            ('f0000000-0000-0000-0000-0000000000c1', 'agendada') $$,
  'vencidas viram publicadas; a futura e a da clínica sem autor continuam agendadas');

select is(publish_due_family_broadcasts(), 0, 'segunda rodada não cria nada');

select is((select count(*)::int from feed_posts), 3, 'segunda rodada não duplica posts');

set local role authenticated;
set local request.jwt.claims = '{"sub":"e0000000-0000-0000-0000-00000000a003"}';
select is((select count(*)::int from family_broadcasts), 0, 'recepção não enxerga a biblioteca');

set local request.jwt.claims = '{"sub":"e0000000-0000-0000-0000-00000000a002"}';
select is((select count(*)::int from family_broadcasts), 2, 'gestor enxerga só as campanhas da própria clínica');

select is(
  (select delivered from family_broadcast_delivery_counts() where broadcast_id = 'f0000000-0000-0000-0000-0000000000a1'),
  3, 'gestor vê a contagem de entregas da própria campanha');


-- Enquete de um toque
reset role;
insert into family_broadcasts (id, clinic_id, title, body, poll_options, scheduled_for, created_by) values
  ('f0000000-0000-0000-0000-0000000000a3', 'c0000000-0000-0000-0000-0000000000a1', 'A enquete', 'Qual horário prefere?',
   array['Sábado de manhã', 'Fim da tarde', 'Online'], now() - interval '1 hour', 'e0000000-0000-0000-0000-00000000a002');

select is(publish_due_family_broadcasts(), 3, 'a enquete vencida entrega a R1, R4 e R5');

select is(
  (select poll_options from feed_posts where broadcast_id = 'f0000000-0000-0000-0000-0000000000a3' and patient_id = 'd0000000-0000-0000-0000-0000000001a1'),
  array['Sábado de manhã', 'Fim da tarde', 'Online'], 'o post da enquete leva as opções');

set local role authenticated;
set local request.jwt.claims = '{"sub":"e0000000-0000-0000-0000-000000000001"}';
select vote_family_poll('f0000000-0000-0000-0000-0000000000a3', 1);
select vote_family_poll('f0000000-0000-0000-0000-0000000000a3', 2);
select is(
  (select option_index::int from family_poll_votes where broadcast_id = 'f0000000-0000-0000-0000-0000000000a3'),
  2, 'votar de novo troca o voto (um voto por responsável)');

set local request.jwt.claims = '{"sub":"e0000000-0000-0000-0000-000000000002"}';
select throws_ok(
  $$ select vote_family_poll('f0000000-0000-0000-0000-0000000000a3', 0) $$,
  'enquete não encontrada', 'quem não recebeu a enquete não vota');

set local request.jwt.claims = '{"sub":"e0000000-0000-0000-0000-000000000001"}';
select throws_ok(
  $$ select vote_family_poll('f0000000-0000-0000-0000-0000000000a3', 5) $$,
  'opção inválida', 'opção que não existe é recusada');

set local request.jwt.claims = '{"sub":"e0000000-0000-0000-0000-000000000004"}';
select is((select count(*)::int from family_poll_votes), 0, 'cada responsável só enxerga o próprio voto');

set local request.jwt.claims = '{"sub":"e0000000-0000-0000-0000-00000000a002"}';
select is(
  (select votes from family_poll_results() where broadcast_id = 'f0000000-0000-0000-0000-0000000000a3' and option_index = 2),
  1, 'gestor vê o placar agregado');

set local request.jwt.claims = '{"sub":"e0000000-0000-0000-0000-00000000a003"}';
select is((select count(*)::int from family_poll_results()), 0, 'recepção não vê o placar');

reset role;
update family_broadcasts set published_at = now() - interval '20 days' where id = 'f0000000-0000-0000-0000-0000000000a3';
set local role authenticated;
set local request.jwt.claims = '{"sub":"e0000000-0000-0000-0000-000000000004"}';
select throws_ok(
  $$ select vote_family_poll('f0000000-0000-0000-0000-0000000000a3', 0) $$,
  'enquete encerrada', 'depois de 14 dias a enquete encerra');

select * from finish();
rollback;
