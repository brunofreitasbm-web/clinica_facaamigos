// Leitura consolidada de UM paciente para as tools do MCP. Só colunas permitidas:
// nunca CPF, telefone, e-mail, endereço, CID, laudo, medicação, carteirinha.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { DEV_CLINIC_ID } from "@/lib/constants";
import { computeStage } from "@/lib/patient-stage";
import { CANCELLED_APPOINTMENT_STATUSES, computeJourney, type Journey } from "@/lib/patient-journey-pure";
import { fmtDateTime } from "@/lib/format";
import { nameMatches, TZ } from "./format";

export type Db = SupabaseClient<Database>;

export type PatientRef = { id: string; full_name: string; birth_date: string; status: string };

// shortcut: cache de nomes por instância do servidor (60 s); nomes novos podem demorar 1 min para aparecer.
let namesCache: { at: number; rows: PatientRef[] } | null = null;

async function allPatientRefs(db: Db): Promise<PatientRef[]> {
  if (namesCache && Date.now() - namesCache.at < 60_000) return namesCache.rows;
  const rows: PatientRef[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await db
      .from("patients")
      .select("id, full_name, birth_date, status")
      .eq("clinic_id", DEV_CLINIC_ID)
      .order("full_name")
      .range(from, from + 999);
    if (error) throw new Error(`Falha ao ler pacientes: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  namesCache = { at: Date.now(), rows };
  return rows;
}

/** Pacientes cujo nome contém todas as palavras digitadas (sem acento/caixa). */
export async function findPatients(db: Db, query: string): Promise<PatientRef[]> {
  const all = await allPatientRefs(db);
  return all.filter((p) => nameMatches(p.full_name, query));
}

/**
 * Resolve o nome para UM paciente. Se houver 0 ou vários, devolve a mensagem
 * pronta (o Gemini pergunta ao usuário qual é).
 */
export async function resolvePatient(db: Db, query: string): Promise<{ patient: PatientRef } | { message: string }> {
  const found = await findPatients(db, query);
  if (found.length === 0) {
    return { message: `Nenhum paciente encontrado com "${query}". Confira a grafia ou use só o primeiro nome.` };
  }
  if (found.length > 1) {
    const list = found
      .slice(0, 10)
      .map((p) => `- ${p.full_name} (nascimento ${p.birth_date}, ${p.status})`)
      .join("\n");
    return {
      message: `Há ${found.length} pacientes com "${query}". Pergunte ao usuário qual deles (use o nome completo):\n${list}${found.length > 10 ? "\n- …" : ""}`,
    };
  }
  return { patient: found[0] };
}

type Row = Record<string, unknown>;

export type PatientFacts = {
  patient: PatientRef & {
    created_at: string;
    first_contact_at: string | null;
    evaluated_at: string | null;
    first_session_at: string | null;
    contract_sent_at: string | null;
    contract_signed_at: string | null;
    private_specialties: string[] | null;
    entry_source: string | null;
  };
  insurance: { is_private: boolean; plan_name: string | null; insurer: string | null }[];
  guardians: { full_name: string; relationship: string | null; is_financial: boolean; is_emergency_contact: boolean; portal_enabled: boolean }[];
  evaluations: { starts_at: string; status: string; therapist: string | null }[];
  upcoming: { starts_at: string; status: string; discipline: string; therapist: string | null; is_evaluation: boolean }[];
  lastDone: { starts_at: string; discipline: string; therapist: string | null } | null;
  authorizations: { status: string; sessions_authorized: number; sessions_used: number; valid_from: string; valid_to: string; procedure_code: string; insurer: string | null }[];
  drafts: {
    status: string;
    created_at: string;
    last_file_at: string;
    guide_sent_at: string | null;
    plan_authorized_at: string | null;
    plan_denied_at: string | null;
    plan_more_docs_at: string | null;
    authorization_waived: boolean;
    scheduling_enabled_at: string | null;
    returned_to_reception_at: string | null;
  }[];
  plan: { status: string; approved_at: string | null; review_due_at: string | null; version: number; discipline_mix: unknown } | null;
  contract: Row | null;
  journey: Journey;
  stage: 1 | 2 | 3 | 4 | 5;
};

const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export async function loadPatientFacts(db: Db, id: string): Promise<PatientFacts> {
  const nowIso = new Date().toISOString();
  const [pat, ins, gua, evals, upc, last, auths, drafts, plans, contracts] = await Promise.all([
    db
      .from("patients")
      .select("id, full_name, birth_date, status, created_at, first_contact_at, evaluated_at, first_session_at, contract_sent_at, contract_signed_at, private_specialties, entry_source")
      .eq("id", id)
      .eq("clinic_id", DEV_CLINIC_ID)
      .single(),
    db.from("patient_insurance").select("is_private, plan_name, insurers(name)").eq("patient_id", id),
    db.from("guardians").select("full_name, relationship, is_financial, is_emergency_contact, portal_enabled").eq("patient_id", id),
    db
      .from("appointments")
      .select("starts_at, status, therapist:profiles!therapist_id(full_name)")
      .eq("patient_id", id)
      .eq("is_evaluation", true)
      .order("starts_at"),
    db
      .from("appointments")
      .select("starts_at, status, discipline, is_evaluation, therapist:profiles!therapist_id(full_name)")
      .eq("patient_id", id)
      .gte("starts_at", nowIso)
      .not("status", "in", `(${CANCELLED_APPOINTMENT_STATUSES.join(",")})`)
      .order("starts_at")
      .limit(60),
    db
      .from("appointments")
      .select("starts_at, discipline, therapist:profiles!therapist_id(full_name)")
      .eq("patient_id", id)
      .eq("status", "realizada")
      .order("starts_at", { ascending: false })
      .limit(1),
    db
      .from("authorizations")
      .select("status, sessions_authorized, sessions_used, valid_from, valid_to, procedure_code, patient_insurance!inner(patient_id, insurers(name))")
      .eq("patient_insurance.patient_id", id)
      .order("valid_to", { ascending: false })
      .limit(10),
    db
      .from("registration_drafts")
      .select("status, created_at, last_file_at, guide_sent_at, plan_authorized_at, plan_denied_at, plan_more_docs_at, authorization_waived, scheduling_enabled_at, returned_to_reception_at")
      .eq("patient_id", id)
      .neq("status", "rejected")
      .order("created_at", { ascending: false }),
    db
      .from("treatment_plans")
      .select("status, approved_at, review_due_at, version, discipline_mix")
      .eq("patient_id", id)
      .order("version", { ascending: false })
      .limit(1),
    db
      .from("patient_contracts")
      .select("plan_type, status, start_date, end_date, sessions_per_month, billing_mode, payment_method, monthly_fee, specialty_value, desconto_pct")
      .eq("patient_id", id)
      .order("start_date", { ascending: false })
      .limit(1),
  ]);

  if (pat.error || !pat.data) throw new Error("Paciente não encontrado.");
  const patient = pat.data as PatientFacts["patient"];

  const therapistName = (r: unknown): string | null => one((r as { therapist?: { full_name: string } | { full_name: string }[] | null }).therapist)?.full_name ?? null;

  const evaluations = ((evals.data ?? []) as unknown as Row[]).map((r) => ({ starts_at: r.starts_at as string, status: r.status as string, therapist: therapistName(r) }));
  const upcoming = ((upc.data ?? []) as unknown as Row[]).map((r) => ({
    starts_at: r.starts_at as string,
    status: r.status as string,
    discipline: r.discipline as string,
    is_evaluation: r.is_evaluation as boolean,
    therapist: therapistName(r),
  }));
  const lastRow = ((last.data ?? []) as unknown as Row[])[0];
  const lastDone = lastRow ? { starts_at: lastRow.starts_at as string, discipline: lastRow.discipline as string, therapist: therapistName(lastRow) } : null;

  const authorizations = ((auths.data ?? []) as unknown as Row[]).map((r) => ({
    status: r.status as string,
    sessions_authorized: r.sessions_authorized as number,
    sessions_used: r.sessions_used as number,
    valid_from: r.valid_from as string,
    valid_to: r.valid_to as string,
    procedure_code: r.procedure_code as string,
    insurer: one(one(r.patient_insurance as { insurers?: { name: string } | { name: string }[] | null })?.insurers)?.name ?? null,
  }));

  const draftRows = (drafts.data ?? []) as PatientFacts["drafts"];
  const planRow = ((plans.data ?? []) as unknown as PatientFacts["plan"][])[0] ?? null;
  const hasActiveAuthorization = authorizations.some((a) => a.status === "ativa");
  const hasEvaluationScheduled = evaluations.some((e) => !(CANCELLED_APPOINTMENT_STATUSES as readonly string[]).includes(e.status));
  const nextSession = upcoming.find((u) => !u.is_evaluation);

  const journey = computeJourney({
    patient,
    planAuthorizedByDraft: draftRows.some((d) => d.plan_authorized_at || d.authorization_waived || d.scheduling_enabled_at),
    guideSent: draftRows.some((d) => d.guide_sent_at),
    authorizationWaived: draftRows.some((d) => d.authorization_waived),
    hasActiveAuthorization,
    evaluations: evaluations.map((e) => ({ starts_at: e.starts_at, status: e.status })),
    planStatus: planRow ? (planRow.approved_at ? "aprovado" : "rascunho") : "nenhum",
    nextSessionAt: nextSession?.starts_at ?? null,
    formatDateTime: (iso) => fmtDateTime(iso, TZ),
  });

  return {
    patient,
    insurance: ((ins.data ?? []) as unknown as Row[]).map((r) => ({
      is_private: r.is_private as boolean,
      plan_name: (r.plan_name as string | null) ?? null,
      insurer: one(r.insurers as { name: string } | { name: string }[] | null)?.name ?? null,
    })),
    guardians: (gua.data ?? []) as PatientFacts["guardians"],
    evaluations,
    upcoming,
    lastDone,
    authorizations,
    drafts: draftRows,
    plan: planRow,
    contract: ((contracts.data ?? []) as Row[])[0] ?? null,
    journey,
    stage: computeStage(patient, hasEvaluationScheduled, hasActiveAuthorization),
  };
}
