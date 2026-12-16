// Monta, a partir do banco, os horários que o bot oferece ao responsável para
// a 1ª avaliação. A regra (preenchimento de turno, avaliadoras, feriados) mora
// em lib/evaluation-offer-slots-pure.ts; aqui só carregamos os dados e
// formatamos os rótulos.
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { NON_OCCURRED_IN_FILTER } from "@/lib/appointment-visibility";
import { civilDateInTimeZone, minuteOfDayInTimeZone, nextCalendarDay, todayInTimeZone, zonedDateTimeToUtc } from "@/lib/timezone";
import { WEEKDAY_SHORT_SUN_FIRST } from "@/lib/weekday-labels";
import { loadClinicCalendar } from "@/lib/clinic-calendar";
import { loadTimeOffBusy } from "@/lib/professional-time-off";
import { minutesToHHMM, timeToMinutes, weekdayOf } from "@/lib/clinic-calendar-pure";
import {
  buildOccupancy,
  filterByWindow,
  FIRST_EVALUATION_EARLIEST_DATE,
  firstOfferDay,
  generateEvaluationCandidates,
  OFFER_PAGE_SIZE,
  pickDistinctDayOfferPage,
  pickOfferBlockPage,
  pickOfferPage,
  type BusyRange,
  type OfferTherapist,
} from "@/lib/evaluation-offer-slots-pure";

/** Quantos dias à frente o bot enxerga. */
const HORIZON_DAYS = 21;

const WEEKDAY_SHORT = WEEKDAY_SHORT_SUN_FIRST;

export type EvaluationOfferSlot = {
  index: number;
  /** Cabe no título de item de lista do WhatsApp (até 24 caracteres). */
  label: string;
  starts_at: string;
  ends_at: string;
  therapist_id: string;
  room_id: string;
  /** Irmãos atendidos logo depois, na ordem (criança 2, 3). Ausente = oferta individual. */
  companions?: { starts_at: string; ends_at: string; therapist_id: string; room_id: string }[];
};

export function formatOfferSlotLabel(date: string, startMin: number): string {
  return `${WEEKDAY_SHORT[weekdayOf(date)]} ${date.slice(8)}/${date.slice(5, 7)} às ${minutesToHHMM(startMin)}`;
}

/**
 * @param page 0 = os 3 primeiros horários na ordem de preenchimento de turno;
 *   1 = "Nenhum serve" → os 3 seguintes; e assim por diante.
 */
export async function computeEvaluationOfferSlots(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any>,
  clinicId: string,
  opts: {
    page?: number;
    nowMs?: number;
    anchorDate?: string | null;
    groupSize?: number;
    minDate?: string | null;
    pageSize?: number;
    preferDistinctDays?: boolean;
  } = {},
): Promise<EvaluationOfferSlot[]> {
  const page = opts.page ?? 0;
  const nowMs = opts.nowMs ?? Date.now();
  const pageSize = opts.pageSize ?? OFFER_PAGE_SIZE;

  const floor = opts.minDate && opts.minDate > FIRST_EVALUATION_EARLIEST_DATE ? opts.minDate : FIRST_EVALUATION_EARLIEST_DATE;
  const days: string[] = [];
  let cursor = firstOfferDay(todayInTimeZone(CLINIC_TIMEZONE), floor);
  for (let i = 0; i < HORIZON_DAYS; i++) {
    days.push(cursor);
    cursor = nextCalendarDay(cursor);
  }

  const [therapistsRes, roomsRes] = await Promise.all([
    admin.from("profiles").select("id").eq("clinic_id", clinicId).eq("is_evaluator", true).eq("active", true),
    admin.from("rooms").select("id").eq("clinic_id", clinicId).eq("is_evaluation_room", true),
  ]);
  const therapistIds = ((therapistsRes.data ?? []) as { id: string }[]).map((t) => t.id);
  const roomIds = ((roomsRes.data ?? []) as { id: string }[]).map((r) => r.id);
  if (therapistIds.length === 0 || roomIds.length === 0) return [];

  const rangeStart = zonedDateTimeToUtc(days[0], "00:00", CLINIC_TIMEZONE).toISOString();
  const rangeEnd = zonedDateTimeToUtc(nextCalendarDay(days[days.length - 1]), "00:00", CLINIC_TIMEZONE).toISOString();

  const toUtcMs = (date: string, minutes: number) => zonedDateTimeToUtc(date, minutesToHHMM(minutes), CLINIC_TIMEZONE).getTime();
  const [availabilityRes, busyRes, calendar, timeOffBusy] = await Promise.all([
    admin
      .from("professional_availability")
      .select("profile_id, day_of_week, start_time, end_time")
      .eq("clinic_id", clinicId)
      .eq("active", true)
      .in("profile_id", therapistIds),
    admin
      .from("appointments")
      .select("therapist_id, room_id, starts_at, ends_at")
      .gte("starts_at", rangeStart)
      .lt("starts_at", rangeEnd)
      .not("status", "in", NON_OCCURRED_IN_FILTER)
      .or(`therapist_id.in.(${therapistIds.join(",")}),room_id.in.(${roomIds.join(",")})`),
    loadClinicCalendar(admin, days[0], days[days.length - 1], clinicId),
    loadTimeOffBusy(admin, clinicId, therapistIds, days, toUtcMs),
  ]);

  // Sem leitura da agenda não dá pra garantir que o horário está livre: erro
  // aqui NÃO vira "agenda vazia" (ofereceria horário ocupado).
  if (busyRes.error) throw new Error(`Falha ao ler a agenda: ${busyRes.error.message}`);

  const windowsByTherapist = new Map<string, Map<number, [number, number][]>>();
  for (const a of (availabilityRes.data ?? []) as { profile_id: string; day_of_week: number; start_time: string; end_time: string }[]) {
    const perDay = windowsByTherapist.get(a.profile_id) ?? new Map<number, [number, number][]>();
    const list = perDay.get(a.day_of_week) ?? [];
    list.push([timeToMinutes(a.start_time), timeToMinutes(a.end_time)]);
    perDay.set(a.day_of_week, list);
    windowsByTherapist.set(a.profile_id, perDay);
  }
  const therapists: OfferTherapist[] = therapistIds.map((id) => ({ id, windows: windowsByTherapist.get(id) ?? null }));

  const busy: BusyRange[] = ((busyRes.data ?? []) as { therapist_id: string; room_id: string | null; starts_at: string; ends_at: string }[]).map((b) => {
    const start = new Date(b.starts_at);
    return {
      therapistId: b.therapist_id,
      roomId: b.room_id,
      startMs: start.getTime(),
      endMs: new Date(b.ends_at).getTime(),
      date: civilDateInTimeZone(start, CLINIC_TIMEZONE),
      startMin: minuteOfDayInTimeZone(start, CLINIC_TIMEZONE),
    };
  });

  const candidates = generateEvaluationCandidates({
    days,
    therapists,
    roomIds,
    // Bloqueios só entram aqui; a ocupação por turno (buildOccupancy) segue só com atendimentos.
    busy: [...busy, ...timeOffBusy],
    businessHours: calendar.businessHours,
    closures: calendar.closures,
    nowMs,
    toUtcMs,
  });

  const windowed = filterByWindow(candidates, opts.anchorDate);
  const groupSize = opts.groupSize ?? 1;
  if (groupSize > 1) {
    return pickOfferBlockPage(windowed, buildOccupancy(busy), page, groupSize).map((block, i) => ({
      index: i + 1,
      label: `${formatOfferSlotLabel(block[0].date, block[0].startMin)} e ${block
        .slice(1)
        .map((c) => minutesToHHMM(c.startMin))
        .join(" e ")}`,
      starts_at: block[0].startsAtIso,
      ends_at: block[0].endsAtIso,
      therapist_id: block[0].therapistId,
      room_id: block[0].roomId,
      companions: block.slice(1).map((c) => ({ starts_at: c.startsAtIso, ends_at: c.endsAtIso, therapist_id: c.therapistId, room_id: c.roomId })),
    }));
  }

  const picked = opts.preferDistinctDays
    ? pickDistinctDayOfferPage(windowed, buildOccupancy(busy), page, pageSize)
    : pickOfferPage(windowed, buildOccupancy(busy), page, pageSize);

  return picked.map((c, i) => ({
    index: i + 1,
    label: formatOfferSlotLabel(c.date, c.startMin),
    starts_at: c.startsAtIso,
    ends_at: c.endsAtIso,
    therapist_id: c.therapistId,
    room_id: c.roomId,
  }));
}
