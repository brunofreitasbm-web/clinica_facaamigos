-- Relatório de avaliação versionado: cada emissão do mesmo paciente é uma nova
-- versão (1, 2, 3...), formando a jornada da criança na aba Evolução.
-- Versões anteriores nunca são alteradas: só se acrescenta uma nova linha.
alter table report_emissions add column if not exists version integer;
alter table report_emissions add column if not exists playground_series_id uuid references playground_series(id) on delete set null;

-- Emissões já existentes recebem versão pela ordem de emissão, por paciente e tipo.
update report_emissions r
   set version = x.rn
  from (
    select id, row_number() over (partition by patient_id, kind order by issued_at, id) as rn
      from report_emissions
  ) x
 where r.id = x.id and r.version is null;

-- Duas emissões simultâneas não podem ficar com o mesmo número.
create unique index if not exists uq_report_emissions_patient_kind_version
  on report_emissions (patient_id, kind, version)
  where version is not null;
