import { DEV_CLINIC_ID } from "@/lib/constants";
import { createAdminClient } from "@/lib/supabase/admin";

export type PendingDevolutiva = { patientId: string; patientName: string; concludedAt: string };

/**
 * Crianças com avaliação concluída e sem devolutiva registrada, da mais antiga
 * para a mais nova. Lê sem RLS: chamar só em tela da equipe clínica com perfil ativo.
 */
export async function getPendingDevolutivas(): Promise<PendingDevolutiva[]> {
  const admin = createAdminClient();
  const [{ data: series }, { data: done }] = await Promise.all([
    admin
      .from("playground_series")
      .select("patient_id, concluded_at, patients(full_name)")
      .eq("clinic_id", DEV_CLINIC_ID)
      .eq("status", "concluida")
      .not("concluded_at", "is", null)
      .order("concluded_at")
      .limit(100),
    admin.from("family_availability").select("patient_id").eq("clinic_id", DEV_CLINIC_ID),
  ]);
  const hasDevolutiva = new Set((done ?? []).map((d) => d.patient_id));
  const seen = new Set<string>();
  const rows: PendingDevolutiva[] = [];
  for (const s of series ?? []) {
    if (hasDevolutiva.has(s.patient_id) || seen.has(s.patient_id)) continue;
    seen.add(s.patient_id);
    const patient = Array.isArray(s.patients) ? s.patients[0] : s.patients;
    rows.push({ patientId: s.patient_id, patientName: patient?.full_name ?? "Criança", concludedAt: s.concluded_at! });
  }
  return rows;
}
