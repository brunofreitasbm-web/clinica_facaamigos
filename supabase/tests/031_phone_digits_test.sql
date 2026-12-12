-- supabase/tests/031_phone_digits_test.sql
-- family_phone_digits (20261128120000_phone_digits_lookup.sql) tem de devolver o mesmo que
-- normalizeDigits (lib/family-otp-pure.ts). Os casos abaixo são lidos por
-- tests/phone-digits-sql.test.ts, que confere cada um contra normalizeDigits: mantenha o formato
-- uma chamada is(family_phone_digits(<entrada>), <esperado ou null>, <descrição>) por linha.
begin;
select plan(13);

select is(family_phone_digits('+55 (11) 99999-8888'), '11999998888', 'DDI 55 + máscara');
select is(family_phone_digits('11999998888'), '11999998888', 'celular sem DDI');
select is(family_phone_digits('(11) 3333-4444'), '1133334444', 'fixo com máscara');
select is(family_phone_digits('5511999998888'), '11999998888', 'DDI 55 com 13 dígitos');
select is(family_phone_digits('551133334444'), '1133334444', 'DDI 55 com 12 dígitos');
select is(family_phone_digits('55999998888'), '55999998888', 'DDD 55 (RS) com 11 dígitos não perde o 55');
select is(family_phone_digits('5533334444'), '5533334444', 'DDD 55 (RS) fixo com 10 dígitos não perde o 55');
select is(family_phone_digits('5555999998888'), '55999998888', 'DDI 55 + DDD 55');
select is(family_phone_digits('  11 99999.8888  '), '11999998888', 'espaços e pontos');
select is(family_phone_digits(''), null, 'vazio vira null');
select is(family_phone_digits('sem numero'), null, 'sem dígitos vira null');
select is(family_phone_digits(null), null, 'null vira null');
select has_index('guardians', 'idx_guardians_phone_digits', 'guardians indexado por phone_digits');

select * from finish();
rollback;
