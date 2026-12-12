import type { Supa } from "@/lib/supa";

export type UnansweredInteressado = {
  patientId: string;
  patientName: string;
  minutesWaiting: number;
  createdAt: string;
};

/**
 * Interessados sem primeiro retorno humano há mais de 15 minutos (§9.1). Depende de
 * `patients.first_contact_at` só ser gravado quando alguém de fato retorna o
 * contato (ver `registerFirstContact` em app/recepcao/pacientes/actions.ts) —
 * nunca no momento do cadastro, senão esse alerta nunca dispara.
 */
export async function getUnansweredInteressados(supabase: Supa, clinicId: string, minutesThreshold = 15): Promise<UnansweredInteressado[]> {
  const cutoff = new Date(Date.now() - minutesThreshold * 60_000).toISOString();

  const { data } = await supabase
    .from("patients")
    .select("id, full_name, created_at")
    .eq("clinic_id", clinicId)
    .eq("status", "interessado")
    .is("first_contact_at", null)
    .lte("created_at", cutoff)
    .order("created_at", { ascending: true });

  // Quem tem contato na esteira (registration_drafts) já é acompanhado lá —
  // pendente, autorizado, dispensado ou com agendamento liberado. Mesma regra
  // de getPendingPatients: listar de novo aqui duplicava a família na fila e
  // mantinha "sem retorno" um interessado que a Supervisão já liberou.
  const interessadoIds = (data ?? []).map((p) => p.id);
  const { data: pipelineDrafts } = interessadoIds.length
    ? await supabase.from("registration_drafts").select("patient_id").in("patient_id", interessadoIds).neq("status", "rejected")
    : { data: [] as { patient_id: string | null }[] };
  const pipelinePatientIds = new Set((pipelineDrafts ?? []).map((d) => d.patient_id).filter((id): id is string => Boolean(id)));

  return (data ?? []).filter((p) => !pipelinePatientIds.has(p.id)).map((p) => ({
    patientId: p.id,
    patientName: p.full_name,
    minutesWaiting: Math.floor((Date.now() - new Date(p.created_at).getTime()) / 60_000),
    createdAt: p.created_at,
  }));
}
