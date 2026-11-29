import type { Supa } from "@/lib/supa";

export type PendingRescheduleRequest = {
  id: string;
  appointmentId: string;
  patientId: string;
  patientName: string;
  message: string;
  createdAt: string;
};

/**
 * Pedidos de remarcação da família ainda não resolvidos (PRD §3.4,
 * reschedule_requests, 20260906000019) — escopados por clínica via
 * appointments→patients (mesmo padrão de getAutoFaltasSemMotivo acima).
 */
export async function getPendingRescheduleRequests(supabase: Supa, clinicId: string): Promise<PendingRescheduleRequest[]> {
  const { data } = await supabase
    .from("reschedule_requests")
    .select("id, appointment_id, message, created_at, appointments!inner(patient_id, patients!inner(id, full_name, clinic_id))")
    .eq("status", "em_analise")
    .eq("appointments.patients.clinic_id", clinicId)
    .order("created_at", { ascending: true });

  return (data ?? []).map((r) => {
    const appt = Array.isArray(r.appointments) ? r.appointments[0] : r.appointments;
    const patient = appt ? (Array.isArray(appt.patients) ? appt.patients[0] : appt.patients) : null;
    return {
      id: r.id,
      appointmentId: r.appointment_id,
      patientId: patient?.id ?? "",
      patientName: patient?.full_name ?? "—",
      message: r.message,
      createdAt: r.created_at,
    };
  });
}
