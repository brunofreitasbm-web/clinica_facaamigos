import { NON_OCCURRED_STATUSES } from "@/lib/appointment-visibility";
import { buildPatientCheckinIndex } from "@/lib/bi-checkin";
import type { Supa } from "@/lib/supa";
import { currentMonthRange } from "../data";
import {
  buildWeekHourHeatmap,
  getOnboardingFunnel,
  getTeamProductivity,
  getPlrTrend,
  getGuiasAutorizadas,
  getFaturadoPorCompetencia,
  buildInsurerConcentration,
} from "./data-quadros";
import { fetchInteligenciaRaw } from "./data-fetch";
import { resolveLiveWindows, resolvePeriodRange } from "./periodo";
import {
  buildBillingTotals,
  buildBotAttendanceStat,
  buildHourlyFlow,
  buildLiveRooms,
  buildStatusDonut,
  buildWeeklyVolume,
  estimateHoursSaved,
} from "./quadros-operacao";
import {
  buildBirthdays,
  buildEvadedStat,
  buildLeads,
  buildPatientsByInsurer,
  buildRevenueByInsurer,
  buildWhatsAppStat,
  selectPatientBase,
} from "./quadros-pacientes";
import { buildClinicCapacity, buildInternCoverage, buildRoomRanking } from "./quadros-salas";
import type { InteligenciaMetrics } from "./tipos";

export type {
  StatusDonutItem,
  WeeklyVolumeItem,
  HourlyFlowItem,
  LiveRoomItem,
  WhatsAppStatItem,
  InsurerPatientCountItem,
  InsurerRevenueItem,
  NewPatientsWeeklyItem,
  EvadedPatientItem,
  EvadedPatientsStat,
  RoomRankingItem,
  AniversarianteItem,
  LeadsStat,
  BotAttendanceStat,
  InteligenciaMetrics,
  ClinicCapacityPeriodKey,
  ClinicCapacityItem,
  RoomCapacityAlert,
  InternShortageAlert,
  InternCoverageItem,
} from "./tipos";

export async function getInteligenciaMetrics(
  supabase: Supa,
  clinicId: string,
  periodKey: string = "month"
): Promise<InteligenciaMetrics> {
  const { startISO: defaultStart, endISO: defaultEnd } = currentMonthRange();
  const now = new Date();
  const range = resolvePeriodRange(periodKey, now, defaultStart, defaultEnd);
  const { startISO, endISO, prevStartISO, prevEndISO } = range;
  const windows = resolveLiveWindows(now);

  const raw = await fetchInteligenciaRaw(supabase, clinicId, now, range, windows);

  const appointments = raw.currentAppointments ?? [];
  const prevApps = raw.prevAppointments ?? [];
  const items = raw.billingItems ?? [];
  const allPats = raw.allPatientsWithStatus ?? [];
  const therapists = raw.therapistsList ?? [];
  const rooms = raw.roomsList ?? [];

  // Regra do BI: só conta atendimento quem fez check-in na recepção.
  // `appointments` (agenda completa) segue sendo usado só no quadro de status.
  const attendedAppointments = appointments.filter((a) => !!a.checkin_at);
  const scheduledAppointments = appointments.length;
  const totalAppointments = attendedAppointments.length;
  const prevMonthAppointments = prevApps.filter((a) => !!a.checkin_at).length;

  // Índice de check-ins (histórico inteiro) → quem é paciente e quem é lead.
  const checkinIndex = buildPatientCheckinIndex(raw.appointmentHistory ?? [], NON_OCCURRED_STATUSES);

  let growthPct = 0;
  if (prevMonthAppointments > 0) {
    growthPct = Math.round(((totalAppointments - prevMonthAppointments) / prevMonthAppointments) * 10000) / 100;
  } else if (totalAppointments > 0) {
    growthPct = 100;
  }

  const { statusDonut, statusTotalCount } = buildStatusDonut(appointments, scheduledAppointments);
  const { weeklyVolume, newPatientsWeekly } = buildWeeklyVolume(startISO, endISO, attendedAppointments, allPats, checkinIndex);
  const billing = buildBillingTotals(items);
  const horasEconomizadas = estimateHoursSaved(
    raw.draftsAutomatedCount ?? 0,
    raw.faqResolvedCount ?? 0,
    raw.intakeScheduledCount ?? 0,
  );
  const horasEconomizadasPrev = estimateHoursSaved(
    raw.prevDraftsAutomatedCount ?? 0,
    raw.prevFaqResolvedCount ?? 0,
    raw.prevIntakeScheduledCount ?? 0,
  );
  const botAttendance = buildBotAttendanceStat(raw.attendanceRows ?? [], raw.prevAttendanceRows ?? []);
  const { hourlyFlow, peakHourLabel } = buildHourlyFlow(attendedAppointments);
  const liveRooms = buildLiveRooms(raw.liveAppointmentsData ?? [], rooms);

  const { patientRows, activePatientIds, activePatientsCount } = selectPatientBase(allPats, checkinIndex);
  const whatsappStat = buildWhatsAppStat(patientRows, checkinIndex, startISO, endISO);
  const patientsByInsurer = buildPatientsByInsurer(
    raw.insurersList ?? [],
    raw.patientInsuranceList ?? [],
    activePatientIds,
    activePatientsCount,
  );
  const revenueByInsurer = buildRevenueByInsurer(items);
  const insurerConcentration = buildInsurerConcentration(items);
  const evadedPatientsStat = buildEvadedStat(patientRows);
  const aniversariantes = buildBirthdays(raw.patientsList ?? [], checkinIndex, startISO);

  const { roomAcc, roomRanking, roomsTotalRevenue, roomsAvgOccupancyPct } = buildRoomRanking(
    startISO,
    endISO,
    rooms,
    raw.roomAppointments ?? [],
    items,
  );
  const { clinicCapacity, roomCapacityAlerts } = buildClinicCapacity(roomAcc, raw.clinicCapacityAppointments ?? [], windows);
  const { internShortageAlerts, internCoverage, internCoverageOverallPct } = buildInternCoverage(
    rooms,
    raw.internCheckins ?? [],
    raw.specialtiesList ?? [],
  );

  const weekHourHeatmap = buildWeekHourHeatmap(attendedAppointments);
  const leads = buildLeads(allPats, checkinIndex, startISO, endISO, prevStartISO, prevEndISO);

  const [onboardingFunnel, teamProductivity, plrTrend, guiasAutorizadas, faturadoPorCompetencia] = await Promise.all([
    getOnboardingFunnel(supabase, clinicId, startISO, endISO, allPats, checkinIndex),
    getTeamProductivity(supabase, clinicId, appointments, therapists, startISO, endISO),
    getPlrTrend(supabase, clinicId),
    getGuiasAutorizadas(supabase, clinicId),
    getFaturadoPorCompetencia(supabase),
  ]);

  return {
    totalAppointments,
    scheduledAppointments,
    prevMonthAppointments,
    growthPct,
    leads,
    ...billing,
    statusDonut,
    statusTotalCount,
    weeklyVolume,
    pacientesAtivos: activePatientsCount,
    equipeCount: therapists.length,
    horasEconomizadas,
    horasEconomizadasPrev,
    botAttendance,

    hourlyFlow,
    peakHourLabel,
    liveRooms,
    whatsappStat,
    patientsByInsurer,
    revenueByInsurer,
    newPatientsWeekly,
    evadedPatientsStat,

    aniversariantes,
    roomRanking,
    roomsTotalRevenue,
    roomsAvgOccupancyPct,
    clinicCapacity,
    roomCapacityAlerts,
    internShortageAlerts,
    internCoverage,
    internCoverageOverallPct,

    weekHourHeatmap,
    onboardingFunnel,
    teamProductivity,
    plrTrend,
    insurerConcentration,
    guiasAutorizadas,
    faturadoPorCompetencia,
  };
}
