import type { Supa } from "@/lib/supa";
import { pickReportDue, type ReportDueItem } from "./report-due-pure";

/**
 * Devolutivas já agendadas (futuras) sem relatório de avaliação emitido.
 * 3 consultas, as duas últimas em paralelo (sem N+1). Chamar com o cliente
 * admin, depois de checar o papel.
 */
export async function getReportDue(admin: Supa): Promise<ReportDueItem[]> {
  const { data: appts } = await admin
    .from("appointments")
    .select("patient_id, starts_at, patients(full_name)")
    .eq("is_patient_feedback", true)
    .in("status", ["agendada", "confirmada"])
    .gt("ends_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(100);
  const rows = appts ?? [];
  if (rows.length === 0) return [];
  const patientIds = [...new Set(rows.map((a) => a.patient_id))];

  const [{ data: emissions }, { data: series }] = await Promise.all([
    admin.from("report_emissions").select("patient_id").eq("kind", "relatorio_playground").in("patient_id", patientIds),
    admin
      .from("playground_series")
      .select("id, patient_id, created_at")
      .in("patient_id", patientIds)
      .in("status", ["liberada", "concluida"])
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  const latestSeries = new Map<string, string>();
  for (const s of series ?? []) if (!latestSeries.has(s.patient_id)) latestSeries.set(s.patient_id, s.id);

  return pickReportDue(
    rows.map((a) => {
      const p = Array.isArray(a.patients) ? a.patients[0] : a.patients;
      return {
        patientId: a.patient_id,
        patientName: p?.full_name ?? "Criança",
        startsAt: a.starts_at,
        seriesId: latestSeries.get(a.patient_id) ?? null,
      };
    }),
    new Set((emissions ?? []).map((e) => e.patient_id)),
  );
}
