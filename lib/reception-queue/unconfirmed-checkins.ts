import type { Supa } from "@/lib/supa";

export type UnconfirmedCheckin = {
  id: string;
  patientId: string | null;
  patientName: string;
  ticketLabel: string;
  createdAt: string;
  minutesWaiting: number;
};

/**
 * Chegadas declaradas pelo QR da entrada (checkin_requests, 20260908040000)
 * ainda não confirmadas pela recepção, com mais de MIN_MINUTES_WAITING de
 * espera — abaixo disso a recepção ainda tem tempo de reagir ao som/badge do
 * painel de chegadas sem precisar entrar na fila unificada de pendências.
 * Escopada por `clinic_id` diretamente (e não via patients, como as demais
 * categorias): a linha de "visitante sem agendamento" não tem patient_id.
 */
export async function getUnconfirmedCheckins(supabase: Supa, clinicId: string, minMinutesWaiting = 10): Promise<UnconfirmedCheckin[]> {
  const cutoff = new Date(Date.now() - minMinutesWaiting * 60_000).toISOString();

  const { data } = await supabase
    .from("checkin_requests")
    .select("id, ticket_label, created_at, patient_id, declared_first_name, patients(full_name)")
    .eq("clinic_id", clinicId)
    .eq("status", "aguardando")
    .lte("created_at", cutoff)
    .order("created_at", { ascending: true });

  return (data ?? []).map((r) => {
    const patient = Array.isArray(r.patients) ? r.patients[0] : r.patients;
    return {
      id: r.id,
      patientId: r.patient_id,
      patientName: patient?.full_name ?? r.declared_first_name,
      ticketLabel: r.ticket_label,
      createdAt: r.created_at,
      minutesWaiting: Math.floor((Date.now() - new Date(r.created_at).getTime()) / 60_000),
    };
  });
}
