import type { Rows } from "./data-fetch";
import type { LiveWindows } from "./periodo";
import type {
  ClinicCapacityItem,
  ClinicCapacityPeriodKey,
  InternCoverageItem,
  InternShortageAlert,
  RoomCapacityAlert,
  RoomRankingItem,
} from "./tipos";

const HOURS_PER_BUSINESS_DAY = 10;
const HOURS_MANHA = 4;
const HOURS_TARDE = 5;
const HOURS_DIA = 10;
const CAPACITY_ALERT_THRESHOLD_PCT = 80;
const INTERN_DEFICIT_ALERT_THRESHOLD_PCT = 20;

export type RoomAcc = {
  roomName: string;
  capacity: number;
  isEvaluationRoom: boolean;
  totalRevenue: number;
  paidRevenue: number;
  pendingRevenue: number;
  appointmentsCount: number;
  bookedHours: number;
};

function countBusinessDays(start: Date, end: Date): number {
  let count = 0;
  for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
    const weekday = d.getDay();
    if (weekday !== 0 && weekday !== 6) count++;
  }
  return count;
}

export function buildRoomRanking(
  startISO: string,
  endISO: string,
  roomsList: Rows<"roomsList">,
  roomAppointments: Rows<"roomAppointments">,
  items: Rows<"billingItems">,
) {
  const availableHoursPerRoom = Math.max(1, countBusinessDays(new Date(startISO), new Date(endISO))) * HOURS_PER_BUSINESS_DAY;
  const roomAcc = new Map<string, RoomAcc>();

  for (const room of roomsList) {
    roomAcc.set(room.id, {
      roomName: room.name,
      capacity: room.capacity,
      isEvaluationRoom: room.is_evaluation_room,
      totalRevenue: 0,
      paidRevenue: 0,
      pendingRevenue: 0,
      appointmentsCount: 0,
      bookedHours: 0,
    });
  }

  for (const app of roomAppointments) {
    if (!app.room_id) continue;
    const acc = roomAcc.get(app.room_id);
    if (!acc) continue;
    acc.appointmentsCount++;
    const durationHours = (new Date(app.ends_at).getTime() - new Date(app.starts_at).getTime()) / (1000 * 60 * 60);
    if (durationHours > 0) acc.bookedHours += durationHours;
  }

  for (const item of items) {
    const appRow = Array.isArray(item.appointments) ? item.appointments[0] : item.appointments;
    const roomId = appRow?.room_id ?? null;
    if (!roomId) continue;
    const acc = roomAcc.get(roomId);
    if (!acc) continue;
    const val = Number(item.amount || 0);
    acc.totalRevenue += val;
    if (item.status === "pago" || item.paid_at != null) {
      acc.paidRevenue += val;
    } else {
      acc.pendingRevenue += val;
    }
  }

  const roomRanking: RoomRankingItem[] = [...roomAcc.entries()]
    .map(([roomId, acc]) => ({
      roomId,
      roomName: acc.roomName,
      capacity: acc.capacity,
      isEvaluationRoom: acc.isEvaluationRoom,
      totalRevenue: acc.totalRevenue,
      paidRevenue: acc.paidRevenue,
      pendingRevenue: acc.pendingRevenue,
      appointmentsCount: acc.appointmentsCount,
      bookedHours: Math.round(acc.bookedHours * 10) / 10,
      occupancyPct: Math.min(100, Math.round((acc.bookedHours / availableHoursPerRoom) * 1000) / 10),
    }))
    .sort((a, b) => b.totalRevenue - a.totalRevenue);

  const roomsTotalRevenue = roomRanking.reduce((sum, r) => sum + r.totalRevenue, 0);
  const roomsAvgOccupancyPct =
    roomRanking.length > 0
      ? Math.round((roomRanking.reduce((sum, r) => sum + r.occupancyPct, 0) / roomRanking.length) * 10) / 10
      : 0;

  return { roomAcc, roomRanking, roomsTotalRevenue, roomsAvgOccupancyPct };
}

function sumBookedHours(roomAcc: Map<string, RoomAcc>, appointments: Rows<"clinicCapacityAppointments">, w: LiveWindows) {
  const { todayStart, todayEnd, weekStart, weekEnd, monthStart, monthEnd } = w;
  let manhaHours = 0;
  let tardeHours = 0;
  let diaHours = 0;
  let semanaHours = 0;
  let mesHours = 0;

  type ShiftAcc = { manha: number; tarde: number };
  const roomWeeklyShift = new Map<string, ShiftAcc>();

  for (const app of appointments) {
    if (!app.room_id || !roomAcc.has(app.room_id)) continue;
    const appStart = new Date(app.starts_at);
    const durationHours = (new Date(app.ends_at).getTime() - appStart.getTime()) / (1000 * 60 * 60);
    if (durationHours <= 0) continue;

    if (appStart >= monthStart && appStart < monthEnd) mesHours += durationHours;

    const inCurrentWeek = appStart >= weekStart && appStart < weekEnd;
    if (inCurrentWeek) {
      semanaHours += durationHours;
      const shiftAcc = roomWeeklyShift.get(app.room_id) ?? { manha: 0, tarde: 0 };
      if (appStart.getHours() < 12) shiftAcc.manha += durationHours;
      else shiftAcc.tarde += durationHours;
      roomWeeklyShift.set(app.room_id, shiftAcc);
    }

    if (appStart >= todayStart && appStart < todayEnd) {
      diaHours += durationHours;
      if (appStart.getHours() < 12) manhaHours += durationHours;
      else tardeHours += durationHours;
    }
  }

  return { manhaHours, tardeHours, diaHours, semanaHours, mesHours, roomWeeklyShift };
}

function buildRoomCapacityAlerts(
  roomAcc: Map<string, RoomAcc>,
  roomWeeklyShift: Map<string, { manha: number; tarde: number }>,
  businessDaysThisWeek: number,
): RoomCapacityAlert[] {
  const roomCapacityAlerts: RoomCapacityAlert[] = [];

  for (const [roomId, acc] of roomAcc.entries()) {
    const shiftAcc = roomWeeklyShift.get(roomId) ?? { manha: 0, tarde: 0 };

    const shiftDefs: { shift: "manha" | "tarde"; shiftLabel: string; bookedHours: number; hoursPerDay: number }[] = [
      { shift: "manha", shiftLabel: "Manhã", bookedHours: shiftAcc.manha, hoursPerDay: HOURS_MANHA },
      { shift: "tarde", shiftLabel: "Tarde", bookedHours: shiftAcc.tarde, hoursPerDay: HOURS_TARDE },
    ];

    for (const def of shiftDefs) {
      const availableHours = businessDaysThisWeek * def.hoursPerDay;
      if (availableHours <= 0) continue;
      const occupancyPct = Math.round((def.bookedHours / availableHours) * 1000) / 10;
      if (occupancyPct >= CAPACITY_ALERT_THRESHOLD_PCT) {
        roomCapacityAlerts.push({
          roomId,
          roomName: acc.roomName,
          shift: def.shift,
          shiftLabel: def.shiftLabel,
          occupancyPct: Math.min(100, occupancyPct),
          bookedHours: Math.round(def.bookedHours * 10) / 10,
          availableHours,
          description: `${acc.roomName} está a ${Math.min(100, occupancyPct)}% da capacidade no turno da ${def.shiftLabel.toLowerCase()} nesta semana.`,
        });
      }
    }
  }

  roomCapacityAlerts.sort((a, b) => b.occupancyPct - a.occupancyPct);
  return roomCapacityAlerts;
}

export function buildClinicCapacity(
  roomAcc: Map<string, RoomAcc>,
  appointments: Rows<"clinicCapacityAppointments">,
  w: LiveWindows,
) {
  const roomsConsidered = roomAcc.size;
  const isTodayBusinessDay = countBusinessDays(w.todayStart, w.todayEnd) > 0;
  const businessDaysThisWeek = countBusinessDays(w.weekStart, w.weekEnd);
  const businessDaysThisMonth = countBusinessDays(w.monthStart, w.monthEnd);
  const { manhaHours, tardeHours, diaHours, semanaHours, mesHours, roomWeeklyShift } = sumBookedHours(roomAcc, appointments, w);

  const capacityBuckets: { key: ClinicCapacityPeriodKey; label: string; bookedHours: number; availableHours: number }[] = [
    { key: "manha", label: "Manhã (hoje)", bookedHours: manhaHours, availableHours: roomsConsidered * (isTodayBusinessDay ? HOURS_MANHA : 0) },
    { key: "tarde", label: "Tarde (hoje)", bookedHours: tardeHours, availableHours: roomsConsidered * (isTodayBusinessDay ? HOURS_TARDE : 0) },
    { key: "dia", label: "Hoje (dia todo)", bookedHours: diaHours, availableHours: roomsConsidered * (isTodayBusinessDay ? HOURS_DIA : 0) },
    { key: "semana", label: "Semana atual", bookedHours: semanaHours, availableHours: roomsConsidered * businessDaysThisWeek * HOURS_DIA },
    { key: "mes", label: "Mês atual", bookedHours: mesHours, availableHours: roomsConsidered * businessDaysThisMonth * HOURS_DIA },
  ];

  const clinicCapacity: ClinicCapacityItem[] = capacityBuckets.map((b) => ({
    key: b.key,
    label: b.label,
    bookedHours: Math.round(b.bookedHours * 10) / 10,
    availableHours: Math.round(b.availableHours * 10) / 10,
    occupancyPct: b.availableHours > 0 ? Math.min(100, Math.round((b.bookedHours / b.availableHours) * 1000) / 10) : 0,
    roomsConsidered,
  }));

  const roomCapacityAlerts = buildRoomCapacityAlerts(roomAcc, roomWeeklyShift, businessDaysThisWeek);
  return { clinicCapacity, roomCapacityAlerts };
}

export function buildInternCoverage(
  roomsList: Rows<"roomsList">,
  internCheckins: Rows<"internCheckins">,
  specialtiesList: Rows<"specialtiesList">,
) {
  const roomSpecialtyMap = new Map((roomsList).map((r) => [r.id, r.specialty_id]));
  const childrenBySpecialty = new Map<string, Set<string>>();

  for (const app of internCheckins) {
    if (!app.patient_id || !app.room_id) continue;
    const specialtyId = roomSpecialtyMap.get(app.room_id);
    if (!specialtyId) continue;
    const appointmentType = app.appointment_types as { requires_intern_ratio: boolean } | null;
    const requiresInternRatio = appointmentType?.requires_intern_ratio ?? true;
    if (!requiresInternRatio) continue;

    const children = childrenBySpecialty.get(specialtyId) ?? new Set<string>();
    children.add(app.patient_id);
    childrenBySpecialty.set(specialtyId, children);
  }

  const internShortageAlerts: InternShortageAlert[] = [];
  const internCoverage: InternCoverageItem[] = [];
  let coverageChildrenTotal = 0;
  let coverageInternsTotal = 0;

  for (const specialty of specialtiesList) {
    const childrenCount = childrenBySpecialty.get(specialty.id)?.size ?? 0;
    const internsCount = specialty.intern_count;

    const coveragePct =
      childrenCount === 0 ? 0 : Math.round((internsCount / childrenCount) * 1000) / 10;
    internCoverage.push({
      specialtyId: specialty.id,
      specialtyLabel: specialty.label,
      childrenCount,
      internsCount,
      coveragePct,
      status:
        childrenCount === 0
          ? "sem_demanda"
          : coveragePct >= 100
            ? "adequada"
            : coveragePct >= 100 - INTERN_DEFICIT_ALERT_THRESHOLD_PCT
              ? "atencao"
              : "critica",
    });
    if (childrenCount > 0) {
      coverageChildrenTotal += childrenCount;
      coverageInternsTotal += internsCount;
    }

    if (childrenCount === 0) continue;

    const deficitPct = Math.round(((childrenCount - internsCount) / childrenCount) * 1000) / 10;
    if (deficitPct >= INTERN_DEFICIT_ALERT_THRESHOLD_PCT) {
      internShortageAlerts.push({
        specialtyId: specialty.id,
        specialtyLabel: specialty.label,
        childrenCount,
        internsCount,
        deficitPct,
        description: `${specialty.label} teve ${childrenCount} criança(s) com check-in nesta semana e apenas ${internsCount} estagiário(s) contratado(s).`,
      });
    }
  }

  internShortageAlerts.sort((a, b) => b.deficitPct - a.deficitPct);

  internCoverage.sort((a, b) => {
    if (a.status === "sem_demanda" && b.status !== "sem_demanda") return 1;
    if (b.status === "sem_demanda" && a.status !== "sem_demanda") return -1;
    if (a.status === "sem_demanda" && b.status === "sem_demanda") {
      return a.specialtyLabel.localeCompare(b.specialtyLabel, "pt-BR");
    }
    return a.coveragePct - b.coveragePct;
  });

  const internCoverageOverallPct =
    coverageChildrenTotal === 0
      ? 0
      : Math.round((coverageInternsTotal / coverageChildrenTotal) * 1000) / 10;

  return { internShortageAlerts, internCoverage, internCoverageOverallPct };
}
