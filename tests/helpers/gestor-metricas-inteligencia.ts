import { mock } from "node:test";
import { createFakeSupabase, type Call, type Result, type Rule } from "./gestor-metricas-supabase.ts";

export const NOW = "2026-11-18T15:00:00.000Z"; // quarta-feira, TZ do processo = UTC nos testes

export function freeze(iso = NOW) {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
}

type Rows = Record<string, unknown>[];

export type InteligenciaScenario = {
  current?: Rows;
  prev?: Rows;
  history?: Rows | ((c: Call) => Result);
  therapists?: Rows;
  billing?: Rows;
  patients?: Rows;
  rooms?: Rows;
  roomAppts?: Rows;
  capacityAppts?: Rows;
  intern?: Rows;
  specialties?: Rows;
  live?: Rows;
  insurers?: Rows;
  patientInsurance?: Rows;
  drafts?: number | null;
  faq?: number | null;
  intakeLeads?: number | null;
  targets?: Rows;
  snapshots?: Rows;
  authFirst?: Rows;
  authActive?: Rows;
  guias?: Rows | ((c: Call) => Result);
  availability?: Rows;
  notes?: Rows;
  /** Faz TODAS as tabelas devolverem erro (data nula). */
  allError?: boolean;
};

const sel = (c: Call) => c.select ?? "";
const ROOM_SELECT = "id, room_id, starts_at, ends_at, status, patients!inner(clinic_id)";

export function inteligenciaRules(s: InteligenciaScenario): Rule[] {
  const err = { data: null, error: { message: "boom" } };
  if (s.allError) {
    return ["appointments", "profiles", "billing_items", "patients", "rooms", "specialties", "insurers", "patient_insurance", "registration_drafts", "twilio_conversations", "insurance_intake_leads", "metabase_attendance_detail", "authorizations", "session_notes", "professional_availability", "targets", "metric_snapshots"].map(
      (table) => ({ table, result: err }),
    );
  }
  return [
    { table: "appointments", when: (c) => sel(c).includes("therapist_id, cancelled_at"), result: { data: s.current ?? [] } },
    { table: "appointments", when: (c) => sel(c) === "id, status, checkin_at, patients!inner(clinic_id)", result: { data: s.prev ?? [] } },
    {
      table: "appointments",
      when: (c) => sel(c).startsWith("patient_id, status, checkin_at"),
      result: typeof s.history === "function" ? s.history : { data: s.history ?? [] },
    },
    { table: "appointments", when: (c) => sel(c) === ROOM_SELECT && c.occurrence === 0, result: { data: s.roomAppts ?? [] } },
    { table: "appointments", when: (c) => sel(c) === ROOM_SELECT && c.occurrence === 1, result: { data: s.capacityAppts ?? [] } },
    { table: "appointments", when: (c) => sel(c).includes("appointment_types"), result: { data: s.intern ?? [] } },
    { table: "appointments", when: (c) => sel(c) === "id, room_id, starts_at, ends_at, status, patient_id, patients!inner(clinic_id)", result: { data: s.live ?? [] } },
    { table: "profiles", result: { data: s.therapists ?? [] } },
    { table: "billing_items", result: { data: s.billing ?? [] } },
    { table: "patients", result: { data: s.patients ?? [] } },
    { table: "rooms", result: { data: s.rooms ?? [] } },
    { table: "specialties", result: { data: s.specialties ?? [] } },
    { table: "insurers", result: { data: s.insurers ?? [] } },
    { table: "patient_insurance", result: { data: s.patientInsurance ?? [] } },
    { table: "registration_drafts", result: { count: s.drafts ?? null } },
    { table: "twilio_conversations", result: { count: s.faq ?? null } },
    { table: "insurance_intake_leads", result: { count: s.intakeLeads ?? null } },
    { table: "authorizations", when: (c) => sel(c).startsWith("created_at, patient_insurance"), result: { data: s.authFirst ?? [] } },
    { table: "authorizations", when: (c) => sel(c) === "patient_insurance!inner(patient_id, patients!inner(clinic_id))", result: { data: s.authActive ?? [] } },
    {
      table: "authorizations",
      when: (c) => sel(c).includes("sessions_authorized"),
      result: typeof s.guias === "function" ? s.guias : { data: s.guias ?? [] },
    },
    { table: "session_notes", result: { data: s.notes ?? [] } },
    { table: "professional_availability", result: { data: s.availability ?? [] } },
    { table: "targets", result: { data: s.targets ?? [] } },
    { table: "metric_snapshots", result: { data: s.snapshots ?? [] } },
  ];
}

export async function runInteligencia(s: InteligenciaScenario, opts: { now?: string; period?: string } = {}) {
  freeze(opts.now ?? NOW);
  const { getInteligenciaMetrics } = await import("@/app/gestor/inteligencia/data");
  const fake = createFakeSupabase(inteligenciaRules(s));
  const metrics = opts.period === undefined
    ? await getInteligenciaMetrics(fake.supabase, "clinic-1")
    : await getInteligenciaMetrics(fake.supabase, "clinic-1", opts.period);
  return { m: metrics, calls: fake.calls };
}

export function findCall(calls: Call[], table: string, when: (c: Call) => boolean = () => true): Call {
  const c = calls.find((x) => x.table === table && when(x));
  if (!c) throw new Error(`chamada não encontrada: ${table}`);
  return c;
}

export const selectIs = (text: string) => (c: Call) => (c.select ?? "") === text;
export const selectHas = (text: string) => (c: Call) => (c.select ?? "").includes(text);

export const hist = (patient_id: string, status = "realizada", checkin_at: string | null = null) => ({ patient_id, status, checkin_at });

export function patient(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    full_name: `Paciente ${id}`,
    birth_date: null,
    status: "ativo",
    created_at: "2026-01-01T00:00:00Z",
    entry_source: null,
    first_contact_at: null,
    evaluated_at: null,
    first_session_at: null,
    ...over,
  };
}

/** Atalho: cria o paciente e o histórico com 1º check-in na data indicada. */
export function checkedIn(id: string, firstCheckinAt = "2026-11-03T12:00:00Z", over: Record<string, unknown> = {}) {
  return { patient: patient(id, over), history: hist(id, "realizada", firstCheckinAt) };
}
