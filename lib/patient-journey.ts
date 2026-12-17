import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { fmtDateTime } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolvePlanPill } from "@/lib/patient-plan-pure";
import { CANCELLED_APPOINTMENT_STATUSES, computeJourney, type Journey } from "@/lib/patient-journey-pure";

type PatientCore = { id: string; status: string; evaluated_at: string | null; first_session_at: string | null };

export type PatientJourneyDetail = {
  journey: Journey;
  particular: boolean;
  evaluationAt: string | null;
  planApprovedAt: string | null;
  /** Nome do convênio identificado (null se particular ou desconhecido). */
  insurerName: string | null;
};

/**
 * Status real de vários pacientes, uma consulta por tabela. Lê só o que a RLS do
 * viewer permitir: sem acesso à esteira/guias, cai no status do paciente
 * (quem tem prontuário já foi promovido pelo plano autorizado).
 */
export async function getPatientJourneys(
  supabase: SupabaseClient<Database>,
  patients: PatientCore[],
): Promise<Map<string, PatientJourneyDetail>> {
  const ids = patients.map((p) => p.id);
  if (ids.length === 0) return new Map();

  const [{ data: evaluations }, { data: drafts }, { data: activeAuths }, { data: plans }, { data: sessions }, { data: insurances }] =
    await Promise.all([
      supabase.from("appointments").select("patient_id, starts_at, status").in("patient_id", ids).eq("is_evaluation", true),
      supabase
        .from("registration_drafts")
        .select("patient_id, guide_sent_at, plan_authorized_at, authorization_waived, scheduling_enabled_at")
        .in("patient_id", ids)
        .neq("status", "rejected"),
      supabase
        .from("authorizations")
        .select("id, patient_insurance!inner(patient_id)")
        .in("patient_insurance.patient_id", ids)
        .eq("status", "ativa"),
      // Só status/data: a RLS de treatment_plans esconde o PTS da recepção, que precisa saber o próximo passo.
      // O chamador já leu os pacientes com a sessão do usuário.
      createAdminClient().from("treatment_plans").select("patient_id, status, approved_at").in("patient_id", ids),
      supabase
        .from("appointments")
        .select("patient_id, starts_at")
        .in("patient_id", ids)
        .eq("is_evaluation", false)
        .not("status", "in", `(${[...CANCELLED_APPOINTMENT_STATUSES, "realizada"].join(",")})`)
        .order("starts_at"),
      supabase.from("patient_insurance").select("patient_id, is_private, insurers(name)").in("patient_id", ids),
    ]);

  const authorized = new Set(
    (activeAuths ?? []).flatMap((a) => {
      const pi = a.patient_insurance as { patient_id: string } | { patient_id: string }[] | null;
      return pi ? [pi].flat().map((x) => x.patient_id) : [];
    }),
  );

  return new Map(
    patients.map((patient) => {
      const own = <T extends { patient_id: string | null }>(rows: T[] | null) => (rows ?? []).filter((r) => r.patient_id === patient.id);
      const myDrafts = own(drafts);
      const myPlans = own(plans);
      const myEvaluations = own(evaluations);
      const pill = resolvePlanPill(own(insurances));
      const particular = pill.kind === "particular";
      const approved = myPlans.find((t) => t.status === "aprovado");
      const journey = computeJourney({
        patient,
        planAuthorizedByDraft: myDrafts.some((d) => d.plan_authorized_at || d.authorization_waived || d.scheduling_enabled_at),
        guideSent: myDrafts.some((d) => d.guide_sent_at),
        authorizationWaived: particular || myDrafts.some((d) => d.authorization_waived),
        hasActiveAuthorization: authorized.has(patient.id),
        evaluations: myEvaluations,
        planStatus: approved ? "aprovado" : myPlans.some((t) => t.status === "rascunho") ? "rascunho" : "nenhum",
        nextSessionAt: own(sessions)[0]?.starts_at ?? null,
        formatDateTime: (iso) => fmtDateTime(iso, CLINIC_TIMEZONE),
      });
      const evaluationAt =
        patient.evaluated_at ??
        myEvaluations
          .filter((e) => !(CANCELLED_APPOINTMENT_STATUSES as readonly string[]).includes(e.status))
          .map((e) => e.starts_at)
          .sort()[0] ??
        null;
      return [patient.id, { journey, particular, evaluationAt, planApprovedAt: approved?.approved_at ?? null, insurerName: pill.kind === "plan" ? pill.name : null }];
    }),
  );
}

/** Status real de um paciente (quadro "Próximo passo"). */
export async function getPatientJourney(supabase: SupabaseClient<Database>, patient: PatientCore): Promise<Journey> {
  return (await getPatientJourneys(supabase, [patient])).get(patient.id)!.journey;
}
