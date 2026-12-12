import { cache } from "react";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { getPendingPatients } from "@/lib/patient-stage";
import { listOverdueSessionNotes } from "@/lib/session-note-pending";
import type { Supa } from "@/lib/supa";
import type { PendingQueueItem } from "./types";
import { attachQueueAssignments } from "./assignments";
import { buildQueueItems } from "./queue-items";
import { getExpiringAuthorizations } from "./expiring-guides";
import { getExpiredDocuments } from "./expired-documents";
import { getUnansweredInteressados } from "./unanswered-interessados";
import { getDirectPatientsAwaitingPlan } from "./direct-patients";
import { getAutoFaltasSemMotivo } from "./auto-faltas";
import { getSessionsWithoutGuide } from "./sessions-without-guide";
import { getPendingRescheduleRequests } from "./reschedule-requests";
import { getAuthorizationRenewalRequests } from "./renewal-requests";
import { getUnconfirmedCheckins } from "./unconfirmed-checkins";
import { getPendingRegistrationDrafts } from "./pending-drafts";

export type { PendingQueueItem, AuthorizationWizardItem } from "./types";
export type { AutoFaltaPendingReason } from "./auto-faltas";
export type {
  PendingDraftFile,
  PendingDraftFact,
  PendingDraftMessage,
  DraftAuthorizedGuide,
  DraftPipeline,
  PendingRegistrationDraft,
  PendingDraftDocumentRequest,
} from "./draft-types";
export { parseGuideProcedures } from "./draft-guide";
export { getPendingFamilyDocuments } from "./family-documents";
export { getPendingRegistrationDrafts } from "./pending-drafts";
export { getConsolidatedRegistrationDraft } from "./consolidated-draft";
export { getSingleRegistrationDraft } from "./single-draft";
export { isAuthorizationQueueItem, isPendingQueueItem } from "./queue-filters";

/** Fila já calculada nesta requisição (layout e página pedem a mesma); fora de uma requisição o cache não retém nada. */
const queuesOfThisRequest = cache(() => new Map<string, Promise<PendingQueueItem[]>>());

async function computeReceptionQueue(supabase: Supa, clinicId: string): Promise<PendingQueueItem[]> {
  const [
    expiringAuths,
    pendingPatients,
    overdueNotes,
    expiredDocuments,
    unansweredInteressados,
    autoFaltas,
    rescheduleRequests,
    renewalRequests,
    pendingRegistrationDrafts,
    unconfirmedCheckins,
    directPatients,
    sessionsWithoutGuide,
  ] = await Promise.all([
    getExpiringAuthorizations(supabase, clinicId),
    getPendingPatients(supabase, 3),
    listOverdueSessionNotes(supabase),
    getExpiredDocuments(supabase, clinicId),
    getUnansweredInteressados(supabase, clinicId),
    getAutoFaltasSemMotivo(supabase, clinicId),
    getPendingRescheduleRequests(supabase, clinicId),
    getAuthorizationRenewalRequests(supabase, clinicId),
    getPendingRegistrationDrafts(supabase, clinicId),
    getUnconfirmedCheckins(supabase, clinicId),
    getDirectPatientsAwaitingPlan(supabase, clinicId),
    getSessionsWithoutGuide(supabase, clinicId),
  ]);

  const items = buildQueueItems({
    expiringAuths,
    pendingPatients,
    overdueNotes,
    expiredDocuments,
    unansweredInteressados,
    autoFaltas,
    rescheduleRequests,
    renewalRequests,
    pendingRegistrationDrafts,
    unconfirmedCheckins,
    directPatients,
    sessionsWithoutGuide,
  });
  return attachQueueAssignments(supabase, clinicId, items);
}

/**
 * Fila única de pendências da recepção (§9.1) — todas as categorias, na ordem
 * dos blocos de categoria. Cada categoria tem sua regra própria; esta função
 * só junta e dá dono + prazo a cada item.
 */
export async function getReceptionQueue(supabase: Supa, clinicId: string = DEV_CLINIC_ID): Promise<PendingQueueItem[]> {
  const byClinic = queuesOfThisRequest();
  let queue = byClinic.get(clinicId);
  if (!queue) {
    queue = computeReceptionQueue(supabase, clinicId);
    byClinic.set(clinicId, queue);
  }
  return queue;
}
