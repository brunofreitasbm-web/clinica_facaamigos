-- Assinatura manuscrita do responsável coletada no PDV ao marcar "Chegou"
-- em uma visita de Avaliação em Ambiente Naturalístico.
alter table playground_visits
  add column if not exists guardian_signature_data_url text
    check (
      guardian_signature_data_url is null
      or (
        guardian_signature_data_url like 'data:image/png;base64,%'
        and length(guardian_signature_data_url) <= 150000
      )
    ),
  add column if not exists guardian_signed_at timestamptz;
