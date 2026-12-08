import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { fmtDateTime } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { CANCELLED_APPOINTMENT_STATUSES, computeJourney, type Journey } from "@/lib/patient-journey-pure";

type PatientCore = { id: string; status: string; evaluated_at: string | null; first_session_at: string | null };

/**
 * Status real do paciente (quadro "Próximo passo"). Lê só o que a RLS do
 * viewer permitir: sem acesso à esteira/guias, cai no status do paciente
 * (quem tem prontuário já foi promovido pelo plano autorizado).
 */
export async function getPatientJourney(supabase: SupabaseClient<Database>, patient: PatientCore): Promise<Journey> {
  const [{ data: evaluations }, { data: drafts }, { data: activeAuth }, { data: plans }, { data: nextSession }] = await Promise.all([
    supabase.from("appointments").select("starts_at, status").eq("patient_id", patient.id).eq("is_evaluation", true),
    supabase
      .from("registration_drafts")
      .select("guide_sent_at, plan_authorized_at, authorization_waived, scheduling_enabled_at")
      .eq("patient_id", patient.id)
      .neq("status", "rejected"),
    supabase
      .from("authorizations")
      .select("id, patient_insurance!inner(patient_id)")
      .eq("patient_insurance.patient_id", patient.id)
      .eq("status", "ativa")
      .limit(1)
      .maybeSingle(),
    // Só o status: a RLS de treatment_plans esconde o PTS da recepção, que precisa saber o próximo passo.
    // O chamador já leu o paciente com a sessão do usuário.
    createAdminClient().from("treatment_plans").select("status").eq("patient_id", patient.id),
    supabase
      .from("appointments")
      .select("starts_at")
      .eq("patient_id", patient.id)
      .eq("is_evaluation", false)
      .not("status", "in", `(${[...CANCELLED_APPOINTMENT_STATUSES, "realizada"].join(",")})`)
      .order("starts_at")
      .limit(1)
      .maybeSingle(),
  ]);

  const rows = drafts ?? [];
  return computeJourney({
    patient,
    planAuthorizedByDraft: rows.some((d) => d.plan_authorized_at || d.authorization_waived || d.scheduling_enabled_at),
    guideSent: rows.some((d) => d.guide_sent_at),
    authorizationWaived: rows.some((d) => d.authorization_waived),
    hasActiveAuthorization: !!activeAuth,
    evaluations: evaluations ?? [],
    planStatus: plans?.some((t) => t.status === "aprovado")
      ? "aprovado"
      : plans?.some((t) => t.status === "rascunho")
        ? "rascunho"
        : "nenhum",
    nextSessionAt: nextSession?.starts_at ?? null,
    formatDateTime: (iso) => fmtDateTime(iso, CLINIC_TIMEZONE),
  });
}
