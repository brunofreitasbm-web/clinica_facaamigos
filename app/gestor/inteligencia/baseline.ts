import { NON_OCCURRED_STATUSES } from "@/lib/appointment-visibility";
import type { Supa } from "@/lib/supa";
import { currentMonthRange } from "../data";
import type { Rows } from "./data-fetch";
import { resolvePeriodRange } from "./periodo";
import { buildRoomRanking } from "./quadros-salas";

/** Base do período anterior (regra 1) para os cartões de salas da Inteligência. */
export type InteligenciaBaseline = {
  roomsHours: number;
  roomsAvgOccupancyPct: number;
};

/**
 * Horas em atendimento e ocupação média das salas no período anterior ao escolhido,
 * pela mesma regra do quadro atual (`buildRoomRanking`, só sessões com check-in). Duas
 * consultas em paralelo, só as colunas usadas; roda ao lado das consultas da página.
 */
export async function getInteligenciaBaseline(
  supabase: Supa,
  clinicId: string,
  periodKey: string,
  now = new Date(),
): Promise<InteligenciaBaseline> {
  const { startISO, endISO } = currentMonthRange();
  const { prevStartISO, prevEndISO } = resolvePeriodRange(periodKey, now, startISO, endISO);

  const [{ data: rooms }, { data: appointments }] = await Promise.all([
    supabase.from("rooms").select("id, name, capacity, is_evaluation_room").eq("clinic_id", clinicId),
    supabase
      .from("appointments")
      .select("id, room_id, starts_at, ends_at, status, patients!inner(clinic_id)")
      .eq("patients.clinic_id", clinicId)
      .not("checkin_at", "is", null)
      .not("status", "in", `(${NON_OCCURRED_STATUSES.join(",")})`)
      .gte("starts_at", prevStartISO)
      .lt("starts_at", prevEndISO),
  ]);

  const { roomRanking, roomsAvgOccupancyPct } = buildRoomRanking(
    prevStartISO,
    prevEndISO,
    (rooms ?? []) as Rows<"roomsList">,
    (appointments ?? []) as Rows<"roomAppointments">,
    [],
  );

  return {
    roomsHours: Math.round(roomRanking.reduce((sum, r) => sum + r.bookedHours, 0) * 10) / 10,
    roomsAvgOccupancyPct,
  };
}
