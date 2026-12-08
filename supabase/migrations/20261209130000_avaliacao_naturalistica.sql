-- Avaliação em Ambiente Naturalístico: locais livres (com ou sem PDV) e o terapeuta
-- escolhendo um ou mais protocolos na hora de avaliar.

alter table playground_locations alter column pos_unit_id drop not null;
alter table playground_locations add column if not exists place_hint text;

comment on column playground_locations.place_hint is
  'Ponto de referência usado na confirmação enviada à família.';

update playground_locations set place_hint = 'de frente para a Loja Renner'
  where name = 'Bosque Grão-Pará' and place_hint is null;
update playground_locations set place_hint = 'próximo às Lojas Americanas'
  where name = 'Parque Shopping' and place_hint is null;

create unique index if not exists playground_locations_clinic_name_uk
  on playground_locations (clinic_id, lower(name));

-- Séries novas não nascem presas a um protocolo/nível (as antigas mantêm os seus).
alter table playground_series alter column protocol_id drop not null;
alter table playground_series alter column level drop not null;

-- Uma série gera um registro oficial por protocolo pontuado.
create unique index if not exists protocol_assessments_playground_series_protocol_uk
  on protocol_assessments (playground_series_id, protocol_id);
drop index if exists protocol_assessments_playground_series_uk;
