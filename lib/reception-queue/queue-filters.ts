import type { PendingQueueItem } from "./types";

/** Paciente já com prontuário: tem cadastro e deixou de ser "interessado". */
function hasMedicalRecord(item: PendingQueueItem): boolean {
  if (item.draft) return Boolean(item.draft.patientId) && item.draft.patientStatus !== null && item.draft.patientStatus !== "interessado";
  return item.category !== "interessado_sem_retorno";
}

/**
 * Separa as duas filas da Recepção, sem sobreposição:
 *  - "Autorizações": lead do WhatsApp ainda sem prontuário (paciente "interessado"
 *    ou sem cadastro) que espera documentos/autorização do plano, até receber o
 *    ok de agendamento — mais o devolvido pela Supervisão;
 *  - "Pendências": só paciente COM prontuário (documento vencido, guia vencendo,
 *    falta sem motivo, remarcação, renovação, cadastro incompleto etc.).
 * Item fora das duas (contato do portal sem prontuário; interessado sem retorno)
 * não aparece em nenhuma — ver isAuthorizationQueueItem/isPendingQueueItem.
 */
export function isAuthorizationQueueItem(item: PendingQueueItem): boolean {
  // Paciente cadastrado direto pela recepção: tem prontuário, mas espera a guia e vive na Fila de entrada.
  if (item.category === "paciente_aguardando_plano") return true;
  const draft = item.draft;
  if (!draft || draft.source !== "whatsapp") return false;
  return !hasMedicalRecord(item) || Boolean(draft.pipeline.returned);
}

export function isPendingQueueItem(item: PendingQueueItem): boolean {
  return hasMedicalRecord(item) && !isAuthorizationQueueItem(item);
}
