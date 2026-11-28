-- Tabela de valores do convênio IASEP (vigência a partir de 01/10/2026),
-- a partir do arquivo tabela_iasep_out2026.csv (códigos Benner, todos "Sem
-- dePara - Código IASEP", ou seja, código novo = código antigo).
-- O convênio IASEP já existe e estava sem nenhuma linha de preço; esta carga
-- é idempotente (não duplica código já cadastrado para o convênio).
-- Regras de sessão/guia ficam nos defaults: o CSV não traz esses dados.

do $$
declare
  r record;
begin
  for r in (select id from insurers where upper(trim(name)) ilike '%IASEP%') loop
    insert into insurer_price_tables (insurer_id, procedure_code, procedure_name, price, valid_from)
    select r.id, v.code, v.name, v.price, date '2026-10-01'
    from (values
      ('80040062', 'FONOAUDIOLOGIA - MÉTODO ABA', 139.00),
      ('80004227', 'Intervenção para Transtorno do Autismo e outros Transtornos do Neurodesenvolvimento', 2200.00),
      ('80040061', 'PSICOLOGIA COMPORTAMENTAL MÉTODO ABA I 08 HORAS - SESSÃO', 1116.00),
      ('80040066', 'EQUOTERAPIA - PACOTE MENSAL', 5040.00),
      ('10101470', 'AVALIAÇÃO - FONOTERAPIA', 40.00),
      ('80011196', 'FONOAUDIOLOGIA (08 SESSÕES) PREVENÇÃO - PACOTE', 280.00),
      ('90014081', 'FONOTERAPIA (SESSÃO)', 35.00),
      ('25023638', 'REABILITAÇÃO LABIRINTICA', 11.85),
      ('80040053', 'HIDROTERAPIA - PACOTE MENSAL', 1088.10),
      ('80040054', 'MUSICOTERAPIA - PACOTE MENSAL', 1994.85),
      ('80040052', 'NEUROPSICOLOGIA - PACOTE MENSAL', 1813.50),
      ('80040058', 'TRATAMENTO NEUROPSICOLÓGICO - PACOTE INDIVIDUAL', 2500.77),
      ('1010074', 'AVALIAÇÃO - NUTRIÇÃO', 40.00),
      ('80011183', 'AVALIAÇÃO C/ NUTRICIONISTA PREVENÇÃO - PACOTE', 55.67),
      ('90016074', 'CONSULTA NUTRIÇÃO - PREVENÇÃO', 55.67),
      ('92011001', 'NUTRIÇÃO (SESSÃO)', 30.00),
      ('37114008', 'ACOMPANHAMENTO TERAPÊUTICO', 35.00),
      ('10101489', 'AVALIAÇÃO - PSICOTERAPIA', 40.00),
      ('80011185', 'AVALIAÇÃO EM PSICOLOGIA PREVENÇÃO - PACOTE', 55.67),
      ('90016065', 'CONSULTA PSICOLOGIA - PREVENÇÃO', 55.67),
      ('80011186', 'PSICOLOGIA (08 SESSÕES) PREVENÇÃO - PACOTE', 240.00),
      ('90014065', 'PSICOTERAPIA (SESSÃO)', 30.00),
      ('80040064', 'PSICOMOTRICIDADE - PACOTE', 139.50),
      ('80040063', 'PSICOPEDAGOGIA - PACOTE', 186.00),
      ('25110009', 'ACOMPANHAMENTO T.OCUPACIONAL', 35.00),
      ('251140042', 'ADEQUAÇÃO DE UNIDADES DE CONTROLE AMBIENTAL', 25.60),
      ('25115003', 'AJUSTE DE ÓRTESES E/OU DEMAIS DISPOSITIVOS DE TECNOLOGIA ASSISTIVA', 38.40),
      ('25114003', 'APLICAÇÃO DE MÉTODOS/TÉCNICAS/ABORDAGENS ESPECÍFICAS', 28.80),
      ('25113001', 'APLICAÇÃO DE TESTES', 64.00),
      ('25114006', 'ATENDIMENTO GRUPAL/GRUPO DE ATIVIDADES', 24.00),
      ('25114007', 'ATIVIDADES EM GRUPO', 24.00),
      ('10101500', 'AVALIAÇÃO - TERAPIA OCUPACIONAL', 40.00),
      ('25111002', 'AVALIAÇÃO DO DESEMPENHO OCUPACIONAL', 32.00),
      ('25111003', 'AVALIAÇÃO DOS COMPONENTES DE DESEMPENHO OCUPACIONAL', 32.00),
      ('25117004', 'CAPACITAÇÃO DE CUIDADORES', 38.40),
      ('25117003', 'ORIENTAÇÃO A CUIDADORES', 32.00),
      ('25117006', 'ORIENTAÇÃO E EDUCAÇÃO EM SAÚDE', 35.20),
      ('25117001', 'ORIENTAÇÃO FAMILIAR', 32.00),
      ('25117005', 'ORIENTAÇÕES A OFICINEIROS', 35.20),
      ('25115004', 'PREPARAÇÃO PRÉ-PROTÉTICA', 32.00),
      ('25114005', 'REALIZAÇÃO DE OFICINAS TERAPÊUTICAS', 24.00),
      ('90001551', 'SESSÃO DE TERAPIA OCUPACIONAL', 30.00),
      ('25117007', 'TERAPIA OCUPACIONAL', 29.70),
      ('80011197', 'TERAPIA OCUPACIONAL (08 SESSÕES) PREVENÇÃO - PACOTE', 280.00),
      ('80040055', 'TERAPIA OCUPACIONAL - PACOTE MENSAL', 1813.50),
      ('80040065', 'TERAPIA OCUPACIONAL C/ INTEGRAÇÃO SENSORIAL - SESSÃO', 140.00),
      ('25114002', 'TRATAMENTO DOS COMPONENTES DE DESEMPENHO OCUPACIONAL', 28.80),
      ('80040051', 'MANUTENÇÃO INTENSIVO THERASUIT - PACOTE 2H/DIA', 3016.00),
      ('80040060', 'MÓDULO INTENSIVO PEDIASUIT - PACOTE DE 3H/DIA', 12320.00),
      ('80040050', 'MÓDULO INTENSIVO THERASUIT - PACOTE DE 3H/DIA', 10000.00),
      ('800033478', 'TRATAMENTO INTENSIVO POR MÉTODO THERASUIT - PROGRAMA DE MANUTENÇÃO', 10000.00),
      ('800033477', 'TRATAMENTO INTENSIVO POR MÉTODO THERASUIT - PROGRAMA INTENSIVO', 10000.00)
    ) as v(code, name, price)
    where not exists (
      select 1 from insurer_price_tables p
      where p.insurer_id = r.id and p.procedure_code = v.code
    );
  end loop;
end $$;
