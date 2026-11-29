import { CANCELLED_APPOINTMENT_STATUSES } from "@/lib/patient-stage";
import {
  pickDirectPatientsAwaitingPlan,
  type DirectPatientAwaitingPlan,
  type DirectPatientRow,
} from "@/lib/direct-patient-queue-pure";
import type { Supa } from "@/lib/supa";

/**
 * Pacientes cadastrados direto pela recepção ("Novo paciente") que esperam a guia do plano.
 * Sem rascunho de WhatsApp não há linha do tempo de autorização, então entram na Fila como item de
 * paciente. A regra de quem entra está em lib/direct-patient-queue-pure.ts.
 */
export async function getDirectPatientsAwaitingPlan(supabase: Supa, clinicId: string): Promise<DirectPatientAwaitingPlan[]> {
  const { data } = await supabase
    .from("patients")
    .select(
      "id, full_name, created_at, evaluated_at, first_session_at, guardians(full_name, phone), patient_insurance(is_private, insurers(name))",
    )
    .eq("clinic_id", clinicId)
    .eq("status", "avaliacao")
    .is("evaluated_at", null)
    .is("first_session_at", null);

  const rows: DirectPatientRow[] = (data ?? []).map((p) => ({
    id: p.id,
    full_name: p.full_name,
    created_at: p.created_at,
    evaluated_at: p.evaluated_at,
    first_session_at: p.first_session_at,
    guardians: (p.guardians ?? []).map((g) => ({ full_name: g.full_name, phone: g.phone })),
    patient_insurance: (p.patient_insurance ?? []).map((i) => {
      const insurer = i.insurers as { name: string } | { name: string }[] | null;
      return { is_private: i.is_private, insurer_name: (Array.isArray(insurer) ? insurer[0]?.name : insurer?.name) ?? null };
    }),
  }));

  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return [];

  const [{ data: auths }, { data: appts }, { data: drafts }] = await Promise.all([
    supabase.from("authorizations").select("patient_insurance!inner(patient_id)").in("patient_insurance.patient_id", ids).eq("status", "ativa"),
    supabase
      .from("appointments")
      .select("patient_id")
      .in("patient_id", ids)
      .eq("is_evaluation", true)
      .not("status", "in", `(${CANCELLED_APPOINTMENT_STATUSES.join(",")})`),
    supabase.from("registration_drafts").select("patient_id").in("patient_id", ids).neq("status", "rejected"),
  ]);

  const withActiveAuthorization = new Set(
    (auths ?? []).flatMap((a) => {
      const pi = a.patient_insurance as { patient_id: string } | { patient_id: string }[] | null;
      if (!pi) return [];
      return Array.isArray(pi) ? pi.map((x) => x.patient_id) : [pi.patient_id];
    }),
  );
  const withEvaluationScheduled = new Set((appts ?? []).map((a) => a.patient_id));
  const withOpenDraft = new Set((drafts ?? []).map((d) => d.patient_id).filter((id): id is string => Boolean(id)));

  return pickDirectPatientsAwaitingPlan(rows, { withActiveAuthorization, withEvaluationScheduled, withOpenDraft });
}
