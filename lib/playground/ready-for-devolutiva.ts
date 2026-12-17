import { DEV_CLINIC_ID } from "@/lib/constants";
import type { Supa } from "@/lib/supa";
import { pickReadyForDevolutiva, type ReadyChild } from "./ready-for-devolutiva-pure";

/**
 * Crianças prontas para o OK da devolutiva. Só olha séries de pacientes sem OK
 * e conta as entradas no banco (2 consultas, sem N+1).
 * Chamar com o cliente admin, depois de checar o papel.
 */
export async function getReadyForDevolutiva(admin: Supa): Promise<ReadyChild[]> {
  const { data: seriesRows } = await admin
    .from("playground_series")
    .select("id, patient_id, patients!inner(full_name, evaluations_completed_at)")
    .eq("clinic_id", DEV_CLINIC_ID)
    .in("status", ["liberada", "concluida"])
    .is("patients.evaluations_completed_at", null)
    .limit(200);
  const series = seriesRows ?? [];
  if (series.length === 0) return [];
  const seriesIds = series.map((s) => s.id);

  // Uma linha por visita, com a contagem de entradas calculada no banco. Ler as
  // entradas uma a uma não serve: passam de 1000 e a API corta em 1000 linhas.
  const { data: visitRows } = await admin
    .from("playground_visits")
    .select("id, series_id, playground_entries(count)")
    .in("series_id", seriesIds)
    .is("cancelled_at", null)
    .limit(1000);

  const filled = new Map<string, number>();
  for (const v of visitRows ?? []) {
    const entries = Array.isArray(v.playground_entries) ? v.playground_entries[0]?.count ?? 0 : 0;
    if (entries > 0) filled.set(v.series_id, (filled.get(v.series_id) ?? 0) + 1);
  }

  return pickReadyForDevolutiva(
    series.map((s) => {
      const p = Array.isArray(s.patients) ? s.patients[0] : s.patients;
      return {
        patientId: s.patient_id,
        patientName: p?.full_name ?? "Criança",
        visitsDone: filled.get(s.id) ?? 0,
        okGiven: false,
      };
    }),
  );
}
