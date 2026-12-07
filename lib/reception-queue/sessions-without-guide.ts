import type { Supa } from "@/lib/supa";

export type SessionWithoutGuide = {
  appointmentId: string;
  patientId: string;
  patientName: string;
  startsAt: string;
};

/**
 * Sessões de plano já realizadas sem guia (fechadas como provisórias), de
 * qualquer data. Treino ABA fica de fora: é pago por várias guias, vincular uma
 * só faturaria a menos.
 */
export async function getSessionsWithoutGuide(supabase: Supa, clinicId: string): Promise<SessionWithoutGuide[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabase as any)
    .from("appointments")
    .select("id, patient_id, starts_at, appointment_types(aba_role), patients!inner(full_name, clinic_id, patient_insurance!inner(is_private))")
    .eq("patients.clinic_id", clinicId)
    .eq("patients.patient_insurance.is_private", false)
    .eq("status", "realizada")
    .eq("is_provisional", true)
    .eq("is_evaluation", false)
    .eq("is_family_meeting", false)
    .eq("is_patient_feedback", false)
    .is("authorization_id", null)
    .order("starts_at", { ascending: true });

  return ((data as any[]) ?? [])
    .filter((a: any) => a.appointment_types?.aba_role !== "treino")
    .map((a: any) => ({
      appointmentId: a.id,
      patientId: a.patient_id,
      patientName: a.patients?.full_name ?? "—",
      startsAt: a.starts_at,
    }));
}
