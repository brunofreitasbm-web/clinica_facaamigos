import { DEV_CLINIC_ID } from "@/lib/constants";
import type { Supa } from "@/lib/supa";
import { pickReadyForDevolutiva, type ReadyChild } from "./ready-for-devolutiva-pure";

/**
 * Crianças prontas para o OK da devolutiva. Só olha séries de pacientes sem OK
 * e só lê `visit_id` das entradas dessas séries (consulta leve, sem N+1).
 * Chamar com o cliente admin, depois de checar o papel.
 */
export async function getReadyForDevolutiva(admin: Supa): Promise<ReadyChild[]> {
  const { data: seriesRows } = await admin
    .from("playground_series")
    .select("id, patient_id, patients!inner(full_name, evaluations_completed_at)")
    .eq("clinic_id", DEV_CLINIC_ID)
    .in("status", ["liberada", "concluida"])
    .is("patients.evaluations_completed_at", null)
    .limit(500);
  const series = seriesRows ?? [];
  if (series.length === 0) return [];
  const seriesIds = series.map((s) => s.id);

  const [{ data: visitRows }, { data: entryRows }] = await Promise.all([
    admin.from("playground_visits").select("id, series_id").in("series_id", seriesIds).is("cancelled_at", null),
    admin.from("playground_entries").select("series_id, visit_id").in("series_id", seriesIds).limit(20000),
  ]);

  const activeVisits = new Set((visitRows ?? []).map((v) => v.id));
  const filled = new Map<string, Set<string>>();
  for (const e of entryRows ?? []) {
    if (!activeVisits.has(e.visit_id)) continue;
    const set = filled.get(e.series_id) ?? new Set<string>();
    set.add(e.visit_id);
    filled.set(e.series_id, set);
  }

  return pickReadyForDevolutiva(
    series.map((s) => {
      const p = Array.isArray(s.patients) ? s.patients[0] : s.patients;
      return {
        patientId: s.patient_id,
        patientName: p?.full_name ?? "Criança",
        visitsDone: filled.get(s.id)?.size ?? 0,
        okGiven: false,
      };
    }),
  );
}
