import type { SupabaseClient } from "@supabase/supabase-js";
import type { BusyRange } from "@/lib/evaluation-offer-slots-pure";
import { timeOffToBusy, type TimeOffRow } from "@/lib/professional-time-off-pure";

/**
 * Bloqueios da supervisão no intervalo [days[0], days.at(-1)] como horário
 * ocupado. Erro de leitura lança: não vira "sem bloqueio" (ofereceria um
 * horário que a supervisão bloqueou).
 */
export async function loadTimeOffBusy(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any>,
  clinicId: string,
  therapistIds: string[],
  days: string[],
  toUtcMs: (date: string, minutes: number) => number,
): Promise<BusyRange[]> {
  const { data, error } = await admin
    .from("professional_time_off")
    .select("profile_id, start_date, end_date, start_time, end_time")
    .eq("clinic_id", clinicId)
    .lte("start_date", days[days.length - 1])
    .gte("end_date", days[0]);
  if (error) throw new Error(`Falha ao ler os bloqueios de agenda: ${error.message}`);
  return timeOffToBusy((data ?? []) as TimeOffRow[], days, therapistIds, toUtcMs);
}
