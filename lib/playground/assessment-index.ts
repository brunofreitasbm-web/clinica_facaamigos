import { DEV_CLINIC_ID } from "@/lib/constants";
import { PROTOCOL_LABEL } from "@/lib/protocol-catalog";
import { fetchAll } from "./fetch-all";
import { pickPrimaryGuardianName } from "./display";
import type { Supa } from "@/lib/supa";
import {
  buildPlaygroundAssessmentIndex,
  type PlaygroundAssessmentRow,
} from "./assessment-index-pure";

/**
 * Lista das avaliações do playground (uma linha por série liberada ou
 * concluída). Chamar com o cliente admin e só depois de
 * `canViewPlaygroundAssessments`.
 */
export async function getPlaygroundAssessmentIndex(admin: Supa): Promise<PlaygroundAssessmentRow[]> {
  const { data: seriesRows } = await admin
    .from("playground_series")
    .select("id, status, total_visits, patient_id, location_id, concluded_at, patients(full_name, birth_date)")
    .eq("clinic_id", DEV_CLINIC_ID)
    .in("status", ["liberada", "concluida"])
    .limit(2000);
  const series = seriesRows ?? [];
  if (series.length === 0) return [];
  const seriesIds = series.map((s) => s.id);
  const patientIds = [...new Set(series.map((s) => s.patient_id))];

  const [{ data: visitRows }, entryRows, { data: locationRows }, { data: guardianRows }] = await Promise.all([
    admin.from("playground_visits").select("id, series_id, visit_no, scheduled_start, arrived_at, cancelled_at").in("series_id", seriesIds),
    fetchAll((from, to) =>
      admin
        .from("playground_entries")
        .select("series_id, visit_id, author_name_snapshot, saved_at, protocol_items(protocols(name))")
        .in("series_id", seriesIds)
        .order("saved_at")
        .order("id")
        .range(from, to),
    ),
    admin.from("playground_locations").select("id, name").eq("clinic_id", DEV_CLINIC_ID),
    patientIds.length
      ? admin.from("guardians").select("patient_id, full_name, is_financial").in("patient_id", patientIds)
      : Promise.resolve({ data: [] as { patient_id: string; full_name: string | null; is_financial: boolean | null }[] }),
  ]);
  const locationName = new Map((locationRows ?? []).map((l) => [l.id, l.name]));
  const guardiansByPatient = new Map<string, { full_name: string | null; is_financial: boolean | null }[]>();
  for (const g of guardianRows ?? []) {
    const list = guardiansByPatient.get(g.patient_id) ?? [];
    list.push({ full_name: g.full_name, is_financial: g.is_financial });
    guardiansByPatient.set(g.patient_id, list);
  }

  return buildPlaygroundAssessmentIndex({
    series: series.map((s) => {
      const p = Array.isArray(s.patients) ? s.patients[0] : s.patients;
      return {
        id: s.id,
        patientId: s.patient_id,
        patientName: p?.full_name ?? "Criança",
        guardianName: pickPrimaryGuardianName(guardiansByPatient.get(s.patient_id)),
        birthDate: p?.birth_date ?? null,
        status: s.status as "liberada" | "concluida",
        totalVisits: s.total_visits,
        locationName: locationName.get(s.location_id) ?? "",
        concludedAt: s.concluded_at,
      };
    }),
    visits: (visitRows ?? []).map((v) => ({
      id: v.id,
      seriesId: v.series_id,
      visitNo: v.visit_no,
      scheduledStart: v.scheduled_start,
      arrivedAt: v.arrived_at,
      cancelledAt: v.cancelled_at,
    })),
    entries: entryRows.map((e) => {
      const item = Array.isArray(e.protocol_items) ? e.protocol_items[0] : e.protocol_items;
      const protocol = Array.isArray(item?.protocols) ? item.protocols[0] : item?.protocols;
      return {
        seriesId: e.series_id,
        visitId: e.visit_id,
        authorName: e.author_name_snapshot,
        savedAt: e.saved_at,
        protocolLabel: protocol ? (PROTOCOL_LABEL[protocol.name] ?? protocol.name) : null,
      };
    }),
  });
}
