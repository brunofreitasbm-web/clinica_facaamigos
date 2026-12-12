-- "Salvar sem enviar" no formulário do robô de autorização (Autorizações).
-- Guarda o formulário do jeito que a recepção deixou (terapias, quantidades,
-- médico, laudo escolhido, observação) para continuar depois. Um rascunho por
-- paciente; é apagado quando o pedido vai para a fila do robô.
-- Sem esta coluna o sistema continua funcionando (o botão não aparece).
--
-- RLS: a coluna herda as políticas de `patients` (update da recepção/supervisor já existe).

alter table patients add column if not exists portal_robot_form_draft jsonb;
