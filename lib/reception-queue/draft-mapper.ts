import { computeLeadPendencies } from "@/lib/lead-pendencies";
import type {
  PendingDraftDocumentRequest,
  PendingDraftMessage,
  PendingRegistrationDraft,
} from "./draft-types";
import type { DraftPendencySources } from "./draft-pendency-sources";
import type { DraftFileRow, DraftRow } from "./draft-select";
import { returnedInfo } from "./draft-select";
import { draftFacts } from "./draft-facts";
import { parseAuthorizedGuide, suggestedGuideFromExtraction } from "./draft-guide";

export type DraftConversationContext = {
  sources: DraftPendencySources;
  messagesByPhone: Map<string, PendingDraftMessage[]>;
  requestsByPhone: Map<string, PendingDraftDocumentRequest[]>;
};

function resolvePatientName(d: DraftRow, patientName: string | undefined, bot: unknown): string | null {
  const ext = d.extracted && typeof d.extracted === "object" ? (d.extracted as Record<string, unknown>) : null;
  const extPat = ext?.patient && typeof ext.patient === "object" ? (ext.patient as Record<string, unknown>) : null;
  const botRec = bot && typeof bot === "object" ? (bot as Record<string, unknown>) : null;
  return (
    patientName ??
    (typeof extPat?.full_name === "string" && extPat.full_name.trim() ? extPat.full_name.trim() : null) ??
    (typeof botRec?.child_name === "string" && botRec.child_name.trim() ? botRec.child_name.trim() : null) ??
    null
  );
}

function pendenciesOf(d: DraftRow, files: DraftFileRow[], sources: DraftPendencySources) {
  return computeLeadPendencies({
    extracted: d.extracted,
    bot: sources.botByDraft.get(d.id) ?? null,
    fileTypes: files.map((f) => f.detected_type),
    patientDocCategories: d.patient_id ? (sources.docCategoriesByPatient.get(d.patient_id) ?? []) : [],
    insurerKnown:
      (d.patient_id ? sources.insuredPatients.has(d.patient_id) : false) ||
      (d.source_phone ? sources.insuredPhones.has(d.source_phone) : false),
    authorizationWaived: d.authorization_waived,
    planAuthorizedAt: d.plan_authorized_at,
    hasAuthorizedGuide: Boolean(d.authorized_guide) || Boolean(d.authorization_id),
    draftStatus: d.status,
    filesCount: files.length,
  });
}

function authorizationStage(d: DraftRow): PendingRegistrationDraft["pipeline"]["authorization"] {
  if (d.plan_authorized_at) return "autorizada";
  if (d.authorization_waived) return "dispensada";
  return d.guide_sent_at ? "enviada" : "pendente";
}

function pipelineOf(d: DraftRow): PendingRegistrationDraft["pipeline"] {
  const sentBy = Array.isArray(d.sent_by) ? d.sent_by[0] : d.sent_by;
  const authorizedBy = Array.isArray(d.authorized_by) ? d.authorized_by[0] : d.authorized_by;
  return {
    authorization: authorizationStage(d),
    guideSentAt: d.guide_sent_at,
    guideSentByName: sentBy?.full_name ?? null,
    authorizedAt: d.plan_authorized_at,
    authorizedByName: authorizedBy?.full_name ?? null,
    authorizedGuide: parseAuthorizedGuide(d.authorized_guide),
    authorizationId: d.authorization_id,
    schedulingEnabledAt: d.scheduling_enabled_at,
    returned: returnedInfo(d),
    planDeniedAt: d.plan_denied_at,
    planAskedMoreDocsAt: d.plan_more_docs_at,
    suggestedGuide: suggestedGuideFromExtraction(d.extracted),
    registered: d.status === "validated" && Boolean(d.patient_id),
  };
}

export function toPendingDraft(d: DraftRow, ctx: DraftConversationContext): PendingRegistrationDraft {
  const patient = Array.isArray(d.patients) ? d.patients[0] : d.patients;
  const files = d.registration_draft_files ?? [];
  const bot = ctx.sources.botByDraft.get(d.id);
  return {
    id: d.id,
    patientId: d.patient_id,
    patientName: resolvePatientName(d, patient?.full_name, bot),
    patientStatus: patient?.status ?? null,
    sourcePhone: d.source_phone,
    source: d.source as "whatsapp" | "portal",
    status: d.status as PendingRegistrationDraft["status"],
    pipeline: pipelineOf(d),
    createdAt: d.created_at,
    guardianMessage: d.guardian_message,
    files: [...files]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((f) => ({
        id: f.id,
        name: f.original_name ?? "arquivo",
        mimeType: f.mime_type,
        detectedType: f.detected_type,
      })),
    facts: draftFacts(d.extracted, bot),
    warnings: d.warnings ?? [],
    error: d.error,
    messages: (d.source_phone ? ctx.messagesByPhone.get(d.source_phone) : undefined) ?? [],
    documentRequests: (d.source_phone ? ctx.requestsByPhone.get(d.source_phone) : undefined) ?? [],
    pendencies: pendenciesOf(d, files, ctx.sources),
  };
}
