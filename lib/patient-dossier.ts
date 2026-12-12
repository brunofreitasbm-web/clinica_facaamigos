import { NON_OCCURRED_IN_FILTER } from "@/lib/appointment-visibility";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { FrequencyDay, GoalRow, EvolutionNote, BillingRow } from "@/components/prontuario/patient-tabs";
import { APPOINTMENT_STATUS_STYLE } from "@/lib/appointment-status-style";
import { getPatientAbaLearningCurves } from "@/lib/patient-metrics";
import type { ProgramTrialSummary } from "@/components/prontuario/aba-learning-curve-chart";
import { fmtDate as fmtDateShared, fmtDateTime as fmtDateTimeShared } from "@/lib/format";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { CANCELLED_APPOINTMENT_STATUSES } from "@/lib/patient-stage";
import type { SessionNoteStructured } from "@/lib/session-note-fields";
import { normalizeAnamneseStructured, type AnamneseRecord } from "@/lib/anamnese-fields";

const fmtDate = (iso: string | null | undefined) => fmtDateShared(iso, CLINIC_TIMEZONE);
const fmtDateTime = (iso: string) => fmtDateTimeShared(iso, CLINIC_TIMEZONE);

export type DocumentRow = {
  id: string;
  category: string;
  uploadedAt: string;
  validUntil: string | null;
  sharedWithFamily: boolean;
  /** Nome do arquivo como foi enviado (WhatsApp/portal); null em documentos antigos. */
  originalName: string | null;
  mimeType: string | null;
  /** De onde veio o arquivo: 'whatsapp' | 'portal' | 'upload' | null (documentos antigos). */
  source: string | null;
  note: string | null;
};

/** Colunas de `documents` que a aba Documentos precisa — usar com `mapDocumentRows`. */
export const DOCUMENT_ROW_COLUMNS =
  "id, category, uploaded_at, valid_until, shared_with_family, original_name, mime_type, source, note";

type DocumentDbRow = {
  id: string;
  category: string;
  uploaded_at: string;
  valid_until: string | null;
  shared_with_family: boolean;
  original_name: string | null;
  mime_type: string | null;
  source: string | null;
  note: string | null;
};

/**
 * Converte o resultado de `select(DOCUMENT_ROW_COLUMNS)`. Recebe `unknown`
 * porque lib/database.types.ts ainda não conhece `original_name`/`mime_type`/
 * `source` (colunas adicionadas depois da última geração dos tipos) — o
 * select tipado por string literal viraria SelectQueryError.
 */
export function mapDocumentRows(raw: unknown): DocumentRow[] {
  return ((raw ?? []) as DocumentDbRow[]).map((d) => ({
    id: d.id,
    category: d.category,
    uploadedAt: d.uploaded_at,
    validUntil: d.valid_until,
    sharedWithFamily: d.shared_with_family,
    originalName: d.original_name,
    mimeType: d.mime_type,
    source: d.source,
    note: d.note,
  }));
}

type UpcomingAppointment = {
  id: string;
  startsAt: string;
  discipline: string;
  therapistName: string;
};

type PatientDossier = {
  frequency: FrequencyDay[];
  goals: GoalRow[];
  planStatusLabel: string | null;
  notes: EvolutionNote[];
  anamneses: AnamneseRecord[];
  documents: DocumentRow[];
  teamText: string[];
  billing: BillingRow[] | null;
  abaPrograms: ProgramTrialSummary[];
  upcoming: UpcomingAppointment[];
  /** Linhas cruas e metas do plano aprovado: a linha do tempo da Supervisão usa sem reconsultar. */
  noteRows: {
    id: string;
    version: number;
    free_text: string | null;
    signed_at: string | null;
    created_at_server: string;
    profiles: { full_name: string } | { full_name: string }[] | null;
  }[];
  documentRows: {
    id: string;
    uploaded_at: string;
    category: string;
    note: string | null;
    profiles: { full_name: string } | { full_name: string }[] | null;
  }[];
  approvedGoals: { id: string; description: string; status: string }[];
};

/**
 * Conteúdo das abas do prontuário (visão geral, evolução, plano, ABA,
 * documentos, financeiro) — extraído de app/recepcao/pacientes/[id]/page.tsx
 * pra ser reusado pela ficha do terapeuta (app/terapeuta/paciente/
 * [patientId]/page.tsx) sem duplicar as ~10 queries.
 *
 * `includeBilling: false` faz a query de billing_items nem ser emitida —
 * "terapeuta não pode ver valores de convênio" (PRD §4) vira ausência de
 * dado, não um filtro de CSS que um DevTools desliga.
 */
export async function getPatientDossier(
  supabase: SupabaseClient<Database>,
  patientId: string,
  opts: { includeBilling: boolean; notesLimit?: number },
): Promise<PatientDossier> {
  const notesLimit = opts.notesLimit ?? 10;

  const [
    { data: recentAppointments },
    { data: treatmentPlans },
    { data: teamAccess },
    { data: documentsRaw },
    { data: notesRaw },
    { data: upcomingRaw },
    { data: anamnesesRaw },
    { data: patientClinical },
    billingResult,
    abaPrograms,
  ] = await Promise.all([
    supabase
      .from("appointments")
      .select("id, starts_at, status")
      .eq("patient_id", patientId)
      .not("status", "in", NON_OCCURRED_IN_FILTER)
      .order("starts_at", { ascending: false })
      .limit(20),
    supabase
      .from("treatment_plans")
      .select("id, status, approved_at, version")
      .eq("patient_id", patientId)
      .order("version", { ascending: false }),
    supabase
      .from("patient_access")
      .select("id, profile_id, profiles!profile_id(full_name, council_type)")
      .eq("patient_id", patientId)
      .eq("access_type", "terapeuta")
      .is("revoked_at", null),
    supabase
      .from("documents")
      .select(`${DOCUMENT_ROW_COLUMNS}, profiles!uploaded_by(full_name)`)
      .eq("patient_id", patientId)
      .order("uploaded_at", { ascending: false }),
    supabase
      .from("session_notes")
      .select(
        "id, version, structured, free_text, signed_at, created_at_server, appointment_id, appointments!inner(patient_id, starts_at), profiles!session_notes_therapist_id_fkey(full_name)",
      )
      .eq("appointments.patient_id", patientId)
      .order("created_at_server", { ascending: false })
      .limit(notesLimit),
    supabase
      .from("appointments")
      .select("id, starts_at, discipline, profiles!therapist_id(full_name)")
      .eq("patient_id", patientId)
      .gte("starts_at", new Date().toISOString())
      .not("status", "in", `(${CANCELLED_APPOINTMENT_STATUSES.join(",")})`)
      .order("starts_at", { ascending: true })
      .limit(10),
    supabase
      .from("anamneses")
      .select(
        "id, conducted_at, free_text, structured, presented_pillars, presented_absence_policy, presented_protocols, profiles!conducted_by(full_name)",
      )
      .eq("patient_id", patientId)
      .order("conducted_at", { ascending: false })
      .limit(5),
    supabase
      .from("patients")
      .select("cid, support_level, comorbidities, medication, allergies")
      .eq("id", patientId)
      .maybeSingle(),
    opts.includeBilling
      ? supabase
          .from("billing_items")
          .select("id, amount, status, appointment_id, appointments!inner(patient_id, starts_at, discipline)")
          .eq("appointments.patient_id", patientId)
          .order("starts_at", { foreignTable: "appointments", ascending: false })
          .limit(20)
      : Promise.resolve({ data: null }),
    getPatientAbaLearningCurves(supabase, patientId),
  ]);

  const treatmentPlan = treatmentPlans?.[0];
  const approvedPlan = treatmentPlans?.find((p) => p.status === "aprovado");
  const planIds = [treatmentPlan?.id, approvedPlan?.id].filter((id): id is string => !!id);
  const { data: planGoals } = planIds.length
    ? await supabase
        .from("plan_goals")
        .select("id, description, domain, criterion, status, treatment_plan_id")
        .in("treatment_plan_id", planIds)
    : { data: null };
  const goals = (planGoals ?? []).filter((g) => g.treatment_plan_id === treatmentPlan?.id);
  const approvedGoals = (planGoals ?? []).filter(
    (g) => g.treatment_plan_id === approvedPlan?.id && (g.status === "ativa" || g.status === "atingida"),
  );

  const frequency: FrequencyDay[] = (recentAppointments ?? [])
    .slice()
    .reverse()
    .map((a) => ({
      id: a.id,
      colorVar: (APPOINTMENT_STATUS_STYLE[a.status] ?? APPOINTMENT_STATUS_STYLE.agendada).colorVar,
      title: `${fmtDate(a.starts_at)} · ${(APPOINTMENT_STATUS_STYLE[a.status] ?? {}).label ?? a.status}`,
    }));

  const goalRows: GoalRow[] = goals.map((g) => ({
    id: g.id,
    title: g.description,
    domain: g.domain,
    criterion: g.criterion,
    status: g.status,
  }));

  const planStatusLabel = treatmentPlan
    ? treatmentPlan.status === "aprovado" && treatmentPlan.approved_at
      ? `aprovado ${fmtDate(treatmentPlan.approved_at)}`
      : treatmentPlan.status
    : null;

  const notes: EvolutionNote[] = (notesRaw ?? []).map((n) => ({
    id: n.id,
    date: fmtDate(n.appointments!.starts_at),
    version: n.version,
    therapistName: (Array.isArray(n.profiles) ? n.profiles[0]?.full_name : n.profiles?.full_name) ?? "—",
    freeText: n.free_text,
    structured: n.structured as SessionNoteStructured | null,
    appointmentId: n.appointment_id,
  }));

  const clinicalContext = patientClinical
    ? {
        cid: patientClinical.cid ?? null,
        supportLevel: patientClinical.support_level ?? null,
        comorbidities: patientClinical.comorbidities ?? null,
        medication: patientClinical.medication ?? null,
        allergies: patientClinical.allergies ?? null,
      }
    : null;

  const anamneses: AnamneseRecord[] = (anamnesesRaw ?? []).map((a) => ({
    id: a.id,
    conductedAt: a.conducted_at,
    dateLabel: fmtDateTime(a.conducted_at),
    evaluatorName: (Array.isArray(a.profiles) ? a.profiles[0]?.full_name : a.profiles?.full_name) ?? "Avaliador",
    freeText: a.free_text,
    structured: normalizeAnamneseStructured(a.structured),
    presentedPillars: a.presented_pillars,
    presentedAbsencePolicy: a.presented_absence_policy,
    presentedProtocols: a.presented_protocols,
    clinical: clinicalContext,
  }));

  const documents: DocumentRow[] = mapDocumentRows(documentsRaw);

  const teamText = (teamAccess ?? []).map((t) => {
    const profile = Array.isArray(t.profiles) ? t.profiles[0] : t.profiles;
    return `${profile?.full_name ?? "—"}${profile?.council_type ? ` · ${profile.council_type}` : ""}`;
  });

  const billing: BillingRow[] | null = billingResult.data
    ? billingResult.data.map((b) => ({
        id: b.id,
        date: fmtDate(b.appointments!.starts_at),
        discipline: b.appointments!.discipline,
        amount: b.amount,
        status: b.status,
      }))
    : null;

  const upcoming: UpcomingAppointment[] = (upcomingRaw ?? []).map((a) => ({
    id: a.id,
    startsAt: a.starts_at,
    discipline: a.discipline,
    therapistName: (Array.isArray(a.profiles) ? a.profiles[0]?.full_name : a.profiles?.full_name) ?? "—",
  }));

  return {
    frequency,
    goals: goalRows,
    planStatusLabel,
    notes,
    anamneses,
    documents,
    teamText,
    billing,
    abaPrograms,
    upcoming,
    noteRows: notesRaw ?? [],
    documentRows: (documentsRaw ?? []) as unknown as PatientDossier["documentRows"],
    approvedGoals,
  };
}
