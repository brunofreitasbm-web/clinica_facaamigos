import type { PendingQueueCategory } from "./types";

/**
 * Prazo padrão por categoria pra pending_queue_assignments (§9.1 "dono +
 * prazo"). Escolha documentada aqui por não existir constante de app
 * compartilhada entre SQL e TS pra isso (mesma situação de
 * ATTENDANCE_GRACE_MINUTES em auto_resolve_appointments):
 *  - interessado_sem_retorno: já é o item mais urgente da fila (só entra depois de
 *    15min sem retorno) — 1h de prazo pra não deixar o interessado esfriar.
 *  - falta_sem_motivo: precisa de contato com a família no mesmo dia — 24h.
 *  - cadastro_incompleto / evolucao_atrasada / remarcacao_solicitada:
 *    mesma janela de 24h — itens que dependem de um
 *    retorno humano rápido, mas não são tão urgentes quanto um interessado novo.
 *  - guia_vencendo / guia_poucas_sessoes / documento_vencido /
 *    renovacao_solicitada: prazos administrativos que dependem de terceiros
 *    (convênio, família trazendo documento) — 3 dias de folga antes de
 *    escalar pro supervisor.
 *  - chegada_nao_confirmada: a família já está fisicamente na clínica (ver
 *    checkin_requests, 20260908040000) — mais urgente até que interessado
 *    sem retorno, porque tem gente esperando no balcão agora, não só um
 *    contato frio. 15min de prazo casa com o degrau de escalonamento do
 *    painel de chegadas (app/recepcao/chegadas).
 */
export const DUE_MINUTES_BY_CATEGORY: Record<PendingQueueCategory, number> = {
  chegada_nao_confirmada: 15,
  paciente_aguardando_plano: 24 * 60,
  interessado_sem_retorno: 60,
  falta_sem_motivo: 24 * 60,
  sessao_sem_guia: 3 * 24 * 60,
  cadastro_incompleto: 24 * 60,
  evolucao_atrasada: 24 * 60,
  remarcacao_solicitada: 24 * 60,
  guia_vencendo: 3 * 24 * 60,
  guia_poucas_sessoes: 3 * 24 * 60,
  documento_vencido: 3 * 24 * 60,
  renovacao_solicitada: 3 * 24 * 60,
  cadastro_assistido_ia: 24 * 60,
};

export const CATEGORY_LABEL: Record<PendingQueueCategory, string> = {
  guia_vencendo: "Guia vencendo",
  guia_poucas_sessoes: "Guia com poucas sessões",
  cadastro_incompleto: "Cadastro incompleto",
  evolucao_atrasada: "Evolução pendente > 24h",
  documento_vencido: "Documento vencido",
  interessado_sem_retorno: "Interessado sem retorno > 15 min",
  falta_sem_motivo: "Falta sem motivo",
  sessao_sem_guia: "Sessão realizada sem guia",
  remarcacao_solicitada: "Pedido de remarcação",
  renovacao_solicitada: "Renovação de guia solicitada",
  cadastro_assistido_ia: "Contatos do WhatsApp — dados e documentos",
  chegada_nao_confirmada: "Chegada aguardando confirmação",
  paciente_aguardando_plano: "Paciente aguardando guia do plano",
};
