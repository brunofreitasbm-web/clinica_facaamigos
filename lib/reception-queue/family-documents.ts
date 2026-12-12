import type { Supa } from "@/lib/supa";

export type PendingFamilyDocument = {
  id: string;
  patientId: string;
  patientName: string;
  note: string | null;
  uploadedAt: string;
};

/**
 * Documentos enviados pela família (PRD §3.6, category='familia_envio',
 * 20260906000020) ainda não conferidos (reviewed_at is null). Conferência é da
 * Supervisão (aba Caixa de entrada) — não entra na fila de pendências da recepção.
 */
export async function getPendingFamilyDocuments(supabase: Supa, clinicId: string): Promise<PendingFamilyDocument[]> {
  const { data } = await supabase
    .from("documents")
    .select("id, note, uploaded_at, patients!inner(id, full_name, clinic_id)")
    .eq("category", "familia_envio")
    .eq("patients.clinic_id", clinicId)
    .is("reviewed_at", null)
    .order("uploaded_at", { ascending: true });

  return (data ?? []).map((d) => {
    const patient = Array.isArray(d.patients) ? d.patients[0] : d.patients;
    return {
      id: d.id,
      patientId: patient?.id ?? "",
      patientName: patient?.full_name ?? "—",
      note: d.note,
      uploadedAt: d.uploaded_at,
    };
  });
}
