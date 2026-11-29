import { draftReadFilters } from "@/lib/intake-detail-pick-pure";

type ProfileName = { full_name: string | null } | { full_name: string | null }[] | null;

export type DraftFileRow = {
  id: string;
  original_name: string | null;
  mime_type: string;
  detected_type: string | null;
  created_at: string;
};

export type DraftRow = {
  id: string;
  patient_id: string | null;
  source: string;
  source_phone: string | null;
  status: string;
  created_at: string;
  guardian_message: string | null;
  extracted: unknown;
  warnings: string[] | null;
  error: string | null;
  guide_sent_at: string | null;
  sent_by: ProfileName;
  plan_authorized_at: string | null;
  authorized_by: ProfileName;
  authorization_waived: boolean;
  authorized_guide: unknown;
  authorization_id: string | null;
  scheduling_enabled_at: string | null;
  returned_to_reception_at: string | null;
  returned_to_reception_reason: string | null;
  returned_by: ProfileName;
  plan_denied_at: string | null;
  plan_more_docs_at: string | null;
  patients: { full_name: string; status: string } | { full_name: string; status: string }[] | null;
  registration_draft_files: DraftFileRow[] | null;
};

const CORE_COLUMNS =
  "id, patient_id, source, source_phone, status, created_at, guardian_message, extracted, warnings, error, guide_sent_at, sent_by:profiles!guide_sent_by(full_name), plan_authorized_at, authorized_by:profiles!plan_authorized_by(full_name), authorization_waived, authorized_guide, authorization_id, scheduling_enabled_at, returned_to_reception_at, returned_to_reception_reason, returned_by:profiles!returned_to_reception_by(full_name)";
const PLAN_OUTCOME_COLUMNS = "plan_denied_at, plan_more_docs_at";
const RELATION_COLUMNS =
  "patients(full_name, status), registration_draft_files(id, original_name, mime_type, detected_type, created_at)";

export const DRAFT_COLUMNS = `${CORE_COLUMNS}, ${PLAN_OUTCOME_COLUMNS}, ${RELATION_COLUMNS}` as const;
/** Leitura sem as colunas plan_denied/plan_more_docs, para quando a migration ainda não foi aplicada. */
export const LEGACY_DRAFT_COLUMNS = `${CORE_COLUMNS}, ${RELATION_COLUMNS}` as const;

export function returnedInfo(d: {
  returned_to_reception_at: string | null;
  returned_to_reception_reason: string | null;
  returned_by: ProfileName;
}): { at: string; reason: string; byName: string | null } | null {
  if (!d.returned_to_reception_at) return null;
  const by = Array.isArray(d.returned_by) ? d.returned_by[0] : d.returned_by;
  return { at: d.returned_to_reception_at, reason: d.returned_to_reception_reason ?? "", byName: by?.full_name ?? null };
}

type DraftReadQuery<Q> = {
  neq(column: "status", value: string): Q;
  or(filters: string): Q;
  in(column: "id", values: string[]): Q;
};

/** Aplica draftReadFilters (lib/intake-detail-pick-pure.ts) a uma leitura de registration_drafts. */
export function applyDraftReadFilters<Q extends DraftReadQuery<Q>>(query: Q, onlyIds?: string[]): Q {
  const f = draftReadFilters(onlyIds);
  let q = query;
  if (f.activeOnly) {
    // Leads ativos da recepção: em triagem/autorização, prontos para agendar ou devolvidos pela Supervisão
    q = q.neq("status", "rejected").or("status.in.(pending,processing,extracted),returned_to_reception_at.not.is.null");
  }
  if (f.ids) q = q.in("id", f.ids);
  return q;
}
