-- Categoria nova da fila da Recepção. 'paciente_aguardando_plano' entra junto:
-- faltava no check, e uma linha inválida derruba o upsert da fila inteira.
alter table pending_queue_assignments drop constraint pending_queue_assignments_category_check;
alter table pending_queue_assignments add constraint pending_queue_assignments_category_check check (category in (
  'guia_vencendo', 'guia_poucas_sessoes', 'cadastro_incompleto', 'evolucao_atrasada', 'documento_vencido',
  'interessado_sem_retorno', 'falta_sem_motivo', 'remarcacao_solicitada', 'documento_familia_novo',
  'renovacao_solicitada', 'cadastro_assistido_ia', 'chegada_nao_confirmada', 'paciente_aguardando_plano',
  'sessao_sem_guia'
));
