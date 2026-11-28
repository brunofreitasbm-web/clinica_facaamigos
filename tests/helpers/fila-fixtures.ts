// Mundo programável para os testes da Fila: monta os handlers do fake de Supabase a partir de um
// "spec" legível (pacientes, rascunhos, guias...), imitando só o que o banco faria com os filtros `in`.
import { createFakeSupabase, ok, type FakeCall, type FakeHandler, type FakeResult, type FakeSupabase } from "./fila-fake-supabase.ts";

export const NOW_ISO = "2026-11-27T15:00:00.000Z";
export const NOW_MS = Date.parse(NOW_ISO);
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/** ISO de "agora - ms". */
export const ago = (ms: number) => new Date(NOW_MS - ms).toISOString();
/** ISO de "agora + ms". */
export const ahead = (ms: number) => new Date(NOW_MS + ms).toISOString();

export type Row = Record<string, unknown>;

export type WorldSpec = {
  // expiring authorizations
  patientsAll?: Row[]; // select "id, full_name"
  patientInsurance?: Row[];
  activeGuides?: Row[];
  // getPendingPatients
  pendingPatients?: Row[];
  evalScheduledPatients?: string[];
  activeAuthPatients?: string[];
  openDraftPatients?: string[]; // patient_id de registration_drafts não rejeitados
  // overdue notes rpc
  overdueNotes?: Row[];
  // documents
  expiredDocs?: Row[];
  // interessados
  interessados?: Row[];
  // direct patients
  directPatients?: Row[];
  // appointments
  autoFaltas?: Row[];
  // reschedule / renewal
  reschedule?: Row[];
  renewals?: Row[];
  renewalPendingGuides?: Row[];
  // drafts
  drafts?: Row[];
  bot?: Record<string, unknown>;
  docCategories?: Row[];
  patientInsuranceLinks?: Row[]; // select "patient_id, insurer_id, is_private"
  conversations?: Row[]; // twilio_conversations
  messages?: Row[];
  // checkins
  checkins?: Row[];
  // assignments
  assignments?: Row[];
  onDuty?: Row | null;
  upserted?: Row[];
  // overrides
  extra?: Record<string, FakeHandler | FakeHandler[]>;
};

const inIds = (call: FakeCall): string[] => {
  const f = call.filters.find((x) => x.method === "in");
  return f ? (f.args[1] as string[]) : [];
};
const inColumn = (call: FakeCall): string => {
  const f = call.filters.find((x) => x.method === "in");
  return f ? (f.args[0] as string) : "";
};

export function buildWorld(spec: WorldSpec = {}): FakeSupabase {
  const idsHandler = (patientIds: string[] | undefined, key: string): FakeHandler => (call) =>
    ok((patientIds ?? []).filter((id) => inIds(call).includes(id)).map((id) => ({ [key]: id })));

  const patients: FakeHandler = (call) => {
    const s = call.select ?? "";
    if (s === "id, full_name") return ok(spec.patientsAll ?? []);
    if (s === "id, full_name, status, created_at, evaluated_at, first_session_at") return ok(spec.pendingPatients ?? []);
    if (s === "id, full_name, created_at") return ok(spec.interessados ?? []);
    if (s.includes("guardians(")) return ok(spec.directPatients ?? []);
    return ok([]);
  };

  const authorizations: FakeHandler = (call) => {
    const s = call.select ?? "";
    if (s.startsWith("id, patient_insurance_id")) return ok(spec.activeGuides ?? []);
    if (s.startsWith("id, previous_authorization_id")) return ok(spec.renewalPendingGuides ?? []);
    // getPendingPatients e fila de paciente direto: guias ativas por paciente
    return ok(
      (spec.activeAuthPatients ?? [])
        .filter((id) => inIds(call).includes(id))
        .map((id) => ({ id: `auth-${id}`, patient_insurance: { patient_id: id } })),
    );
  };

  const appointments: FakeHandler = (call) => {
    if ((call.select ?? "").startsWith("id, starts_at")) return ok(spec.autoFaltas ?? []);
    return idsHandler(spec.evalScheduledPatients, "patient_id")(call);
  };

  const registrationDrafts: FakeHandler = (call) => {
    const s = call.select ?? "";
    if (s === "patient_id") return idsHandler(spec.openDraftPatients, "patient_id")(call);
    if (s === "id, bot_collected") {
      const wanted = inIds(call);
      return ok(Object.entries(spec.bot ?? {}).filter(([id]) => wanted.includes(id)).map(([id, bot_collected]) => ({ id, bot_collected })));
    }
    const rows = spec.drafts ?? [];
    if (call.terminal === "maybeSingle") {
      const eq = call.filters.find((f) => f.method === "eq" && f.args[0] === "id");
      return ok(rows.find((r) => r.id === eq?.args[1]) ?? null);
    }
    const idsFilter = call.filters.find((f) => f.method === "in" && f.args[0] === "id");
    return ok(idsFilter ? rows.filter((r) => (idsFilter.args[1] as string[]).includes(r.id as string)) : rows);
  };

  const documents: FakeHandler = (call) => {
    const s = call.select ?? "";
    if (s.startsWith("category, valid_until")) return ok(spec.expiredDocs ?? []);
    if (s === "patient_id, category") return ok((spec.docCategories ?? []).filter((r) => inIds(call).includes(r.patient_id as string)));
    return ok([]);
  };

  const twilioConversations: FakeHandler = (call) => {
    const phones = inIds(call);
    return ok((spec.conversations ?? []).filter((r) => phones.includes(r.phone_number as string)));
  };

  const messages: FakeHandler = (call) => {
    const convIds = inIds(call);
    const rows = (spec.messages ?? []).filter((r) => convIds.includes(r.conversation_id as string));
    const like = call.filters.find((f) => f.method === "like");
    if (like) return ok(rows.filter((r) => typeof r.template_key === "string" && r.template_key.startsWith("documento_pendente:")));
    return ok(rows);
  };

  const assignments: FakeHandler = (call) => {
    if (call.op === "upsert") return ok(spec.upserted ?? []);
    const wanted = inIds(call);
    return ok((spec.assignments ?? []).filter((r) => wanted.includes(r.item_id as string)));
  };

  const profiles: FakeHandler = () => ok(spec.onDuty ?? null);

  return createFakeSupabase(
    {
      patients,
      patient_insurance: (call) =>
        (call.select ?? "").startsWith("patient_id, insurer_id")
          ? ok((spec.patientInsuranceLinks ?? []).filter((r) => inIds(call).includes(r.patient_id as string)))
          : ok(spec.patientInsurance ?? []),
      authorizations,
      appointments,
      registration_drafts: registrationDrafts,
      documents,
      reschedule_requests: ok(spec.reschedule ?? []),
      authorization_renewal_requests: ok(spec.renewals ?? []),
      twilio_conversations: twilioConversations,
      messages,
      checkin_requests: ok(spec.checkins ?? []),
      pending_queue_assignments: assignments,
      profiles,
      ...(spec.extra ?? {}),
    },
    { list_overdue_session_notes: ok(spec.overdueNotes ?? []) as FakeResult },
  );
}

/** Linha de registration_drafts como o select da fila devolve. */
export function draftRow(over: Row = {}): Row {
  return {
    id: "d1",
    patient_id: null,
    source: "whatsapp",
    source_phone: "+5591900000001",
    status: "extracted",
    created_at: ago(2 * DAY),
    guardian_message: null,
    extracted: null,
    warnings: [],
    error: null,
    guide_sent_at: null,
    sent_by: null,
    plan_authorized_at: null,
    authorized_by: null,
    authorization_waived: false,
    authorized_guide: null,
    authorization_id: null,
    scheduling_enabled_at: null,
    returned_to_reception_at: null,
    returned_to_reception_reason: null,
    returned_by: null,
    plan_denied_at: null,
    plan_more_docs_at: null,
    patients: null,
    registration_draft_files: [],
    ...over,
  };
}

export function fileRow(over: Row = {}): Row {
  return { id: "f1", original_name: "laudo.pdf", mime_type: "application/pdf", detected_type: "laudo_medico", created_at: ago(2 * DAY), ...over };
}
