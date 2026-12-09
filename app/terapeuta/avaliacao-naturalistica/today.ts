import { CLINIC_TIMEZONE, DEV_CLINIC_ID } from "@/lib/constants";
import { nextCalendarDay, todayInTimeZone, zonedDateTimeToUtc } from "@/lib/timezone";
import { openStatuses } from "@/lib/playground/service";
import { computeVisitStatus, statusUrgency } from "@/lib/playground/status";
import { pickPrimaryGuardianName } from "@/lib/playground/display";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Avaliações de hoje, em todos os locais. Lê sem RLS: chamar só em tela da
 * equipe clínica (terapeuta, supervisão, gestão) com perfil ativo.
 */
export async function getTodayEvaluations() {
  const admin = createAdminClient();
  const today = todayInTimeZone(CLINIC_TIMEZONE);
  const { data } = await admin
    .from("playground_visits")
    .select(
      "id, scheduled_start, duration_min, arrived_at, left_at, playground_entries(saved_at), playground_series!inner(clinic_id, status, patient_id, patients(full_name, birth_date), playground_locations(name))",
    )
    .eq("playground_series.clinic_id", DEV_CLINIC_ID)
    .in("playground_series.status", await openStatuses(admin))
    .is("cancelled_at", null)
    .gte("scheduled_start", zonedDateTimeToUtc(today, "00:00", CLINIC_TIMEZONE).toISOString())
    .lt("scheduled_start", zonedDateTimeToUtc(nextCalendarDay(today), "00:00", CLINIC_TIMEZONE).toISOString())
    .order("saved_at", { referencedTable: "playground_entries" })
    .limit(1, { referencedTable: "playground_entries" });

  const patientIds = [
    ...new Set(
      (data ?? []).flatMap((v) => {
        const series = Array.isArray(v.playground_series) ? v.playground_series[0] : v.playground_series;
        return series?.patient_id ? [series.patient_id] : [];
      }),
    ),
  ];
  const { data: guardianRows } = patientIds.length
    ? await admin.from("guardians").select("patient_id, full_name, is_financial").in("patient_id", patientIds)
    : { data: [] as { patient_id: string; full_name: string | null; is_financial: boolean | null }[] };
  const guardiansByPatient = new Map<string, { full_name: string | null; is_financial: boolean | null }[]>();
  for (const g of guardianRows ?? []) {
    const list = guardiansByPatient.get(g.patient_id) ?? [];
    list.push({ full_name: g.full_name, is_financial: g.is_financial });
    guardiansByPatient.set(g.patient_id, list);
  }

  const now = new Date();
  return (data ?? [])
    .map((v) => {
      const series = Array.isArray(v.playground_series) ? v.playground_series[0] : v.playground_series;
      const patient = Array.isArray(series?.patients) ? series.patients[0] : series?.patients;
      const location = Array.isArray(series?.playground_locations) ? series.playground_locations[0] : series?.playground_locations;
      return {
        visitId: v.id,
        scheduledStart: v.scheduled_start,
        patientName: patient?.full_name ?? "Criança",
        guardianName: series?.patient_id ? pickPrimaryGuardianName(guardiansByPatient.get(series.patient_id)) : null,
        birthDate: patient?.birth_date ?? null,
        locationName: location?.name ?? "",
        status: computeVisitStatus(
          {
            scheduledStart: v.scheduled_start,
            durationMin: v.duration_min,
            arrivedAt: v.arrived_at,
            leftAt: v.left_at,
            cancelledAt: null,
            firstEntryAt: v.playground_entries?.[0]?.saved_at ?? null,
          },
          now,
          CLINIC_TIMEZONE,
        ),
      };
    })
    .sort((a, b) => statusUrgency(a.status) - statusUrgency(b.status) || a.scheduledStart.localeCompare(b.scheduledStart));
}
