import { createClient } from "@/lib/supabase/server";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { zonedDateTimeToUtc, todayInTimeZone, nextCalendarDay, civilDateInTimeZone } from "@/lib/timezone";
import { loadHomeCatalog } from "./home-catalog";
import { loadDaySessions } from "./home-day-sessions";
import { loadHomeGuides } from "./home-guides";
import { loadHomeQueue } from "./home-queue";
import { buildRoomsNow, buildDayLog } from "./home-panels";
import { loadFamilyHealthAlerts } from "./family-health";

export async function loadReceptionHome(requestedDate: string | undefined) {
  const supabase = await createClient();

  const today = todayInTimeZone(CLINIC_TIMEZONE);
  const day = requestedDate ?? today;
  const dayStart = zonedDateTimeToUtc(day, "00:00", CLINIC_TIMEZONE).toISOString();
  const dayEnd = zonedDateTimeToUtc(nextCalendarDay(day), "00:00", CLINIC_TIMEZONE).toISOString();
  const now = new Date();
  // §9.3 do PRD: alerta 15 dias antes do vencimento OU ≤4 sessões restantes.
  const fifteenDaysStr = civilDateInTimeZone(new Date(now.getTime() + 15 * 86_400_000), CLINIC_TIMEZONE);

  const catalogPromise = loadHomeCatalog(supabase);
  const [catalog, { appointments, sessions, guardiansByPatient }, { guidesByPatient, expiringRows, abaBalanceByPatient }, queue, familyHealth] =
    await Promise.all([
      catalogPromise,
      loadDaySessions(supabase, dayStart, dayEnd),
      // Guias dependem da lista de pacientes e do catálogo ABA.
      catalogPromise.then((c) =>
        loadHomeGuides(
          supabase,
          c.patients,
          { day, today, fifteenDaysStr, now },
          { poolProcedureCodes: c.abaPoolProcedureCodes, sessionsPerBlock: c.abaSessionsPerBlock },
        ),
      ),
      loadHomeQueue(supabase, day, today),
      loadFamilyHealthAlerts(supabase),
    ]);

  return {
    day,
    today,
    rooms: catalog.rooms,
    patients: catalog.patients,
    therapists: catalog.therapists,
    appointmentTypes: catalog.appointmentTypes,
    abaClasses: catalog.abaClasses,
    sessions,
    guardiansByPatient,
    guidesByPatient,
    expiringRows,
    abaBalanceByPatient,
    ...queue,
    familyHealth,
    roomsNow: buildRoomsNow(catalog.rooms, appointments, now),
    log: buildDayLog(appointments),
  };
}
