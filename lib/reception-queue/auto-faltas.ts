import type { Supa } from "@/lib/supa";

export type AutoFaltaPendingReason = {
  appointmentId: string;
  patientId: string;
  patientName: string;
  startsAt: string;
  minutesAgo: number;
};

/**
 * Faltas marcadas pela rotina automática de baixa de presença
 * (auto_resolve_appointments, supabase/migrations/20260906000016_auto_
 * attendance_resolution.sql) que ainda não têm motivo — a rotina só sabe
 * dizer "não teve check-in", quem preenche o porquê é a recepção (ver
 * setAutoFaltaReason em app/recepcao/agenda/session-actions.ts).
 */
export async function getAutoFaltasSemMotivo(supabase: Supa, clinicId: string): Promise<AutoFaltaPendingReason[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabase as any)
    .from("appointments")
    .select("id, starts_at, patients!inner(id, full_name, clinic_id)")
    .eq("patients.clinic_id", clinicId)
    .eq("status", "falta_familia")
    .eq("auto_marked", true)
    .is("cancel_reason", null)
    .order("starts_at", { ascending: true });

  return ((data as any[]) ?? []).map((a: any) => {
    const patient = Array.isArray(a.patients) ? a.patients[0] : a.patients;
    return {
      appointmentId: a.id,
      patientId: patient?.id ?? "",
      patientName: patient?.full_name ?? "—",
      startsAt: a.starts_at,
      minutesAgo: Math.floor((Date.now() - new Date(a.starts_at).getTime()) / 60_000),
    };
  });
}
