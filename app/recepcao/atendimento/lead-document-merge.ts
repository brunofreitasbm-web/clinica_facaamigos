import type { DocumentExtraction } from "@/lib/document-extraction";
import type { ExtractedLeadInfo } from "./lead-types";

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const GUARDIAN_RELATIONSHIP_LABEL: Record<string, string> = {
  mae: "Mãe",
  pai: "Pai",
  avo: "Avó/Avô",
  tutor: "Responsável",
  outro: "Responsável",
};

export function mergeDocumentIntoLead(
  chat: ExtractedLeadInfo,
  doc: DocumentExtraction,
): ExtractedLeadInfo {
  const guardianFromDoc = doc.guardian.full_name;
  return {
    ...chat,
    fullName: doc.patient.full_name ?? chat.fullName,
    birthDate: doc.patient.birth_date && ISO_DATE.test(doc.patient.birth_date) ? doc.patient.birth_date : chat.birthDate,
    guardianName: chat.guardianName || guardianFromDoc || "",
    guardianEmail:
      chat.guardianEmail || (doc.guardian.email && EMAIL_RE.test(doc.guardian.email) ? doc.guardian.email.toLowerCase() : ""),
    guardianRelationship:
      !chat.guardianName && doc.guardian.relationship
        ? GUARDIAN_RELATIONSHIP_LABEL[doc.guardian.relationship]
        : chat.guardianRelationship,
    chiefComplaint: chat.chiefComplaint || doc.patient.complaint_hint || "",
  };
}

