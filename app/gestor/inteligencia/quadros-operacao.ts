import { APPOINTMENT_STATUS_STYLE } from "@/lib/appointment-status-style";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import { hourInTimeZone } from "@/lib/timezone";
import type { PatientCheckinIndex } from "@/lib/bi-checkin";
import type { Rows } from "./data-fetch";
import type {
  BotAttendanceStat,
  HourlyFlowItem,
  LiveRoomItem,
  NewPatientsWeeklyItem,
  StatusDonutItem,
  WeeklyVolumeItem,
} from "./tipos";

export function buildStatusDonut(appointments: { status: string }[], scheduledAppointments: number) {
  const statusCounts = new Map<string, number>();
  for (const app of appointments) {
    statusCounts.set(app.status, (statusCounts.get(app.status) ?? 0) + 1);
  }

  const COLOR_MAP: Record<string, string> = {
    realizada: "var(--status-realizada)",
    agendada: "var(--status-agendada)",
    cancelada: "var(--status-cancelada)",
    falta: "var(--status-falta)",
    confirmada: "var(--status-confirmada)",
    em_atendimento: "var(--status-em-atendimento)",
    outros: "var(--color-neutral-600)",
  };

  let statusTotalCount = 0;
  const statusDonutRaw: { status: string; label: string; count: number; color: string }[] = [];

  for (const [statusKey, style] of Object.entries(APPOINTMENT_STATUS_STYLE)) {
    const count = statusCounts.get(statusKey) ?? 0;
    if (count > 0) {
      statusTotalCount += count;
      statusDonutRaw.push({
        status: statusKey,
        label: style.label,
        count,
        color: COLOR_MAP[statusKey] || "var(--color-neutral-600)",
      });
    }
  }

  const registeredCount = statusDonutRaw.reduce((sum, item) => sum + item.count, 0);
  if (scheduledAppointments > registeredCount) {
    const remaining = scheduledAppointments - registeredCount;
    statusTotalCount += remaining;
    statusDonutRaw.push({
      status: "outros",
      label: "Outros",
      count: remaining,
      color: COLOR_MAP.outros,
    });
  }

  const statusDonut: StatusDonutItem[] = statusDonutRaw.map((item) => ({
    ...item,
    pct: statusTotalCount > 0 ? Math.round((item.count / statusTotalCount) * 1000) / 10 : 0,
  }));

  return { statusDonut, statusTotalCount };
}

export function buildWeeklyVolume(
  startISO: string,
  endISO: string,
  attendedAppointments: { starts_at: string }[],
  allPats: { id: string }[],
  checkinIndex: PatientCheckinIndex,
) {
  const weeklyVolume: WeeklyVolumeItem[] = [];
  const newPatientsWeekly: NewPatientsWeeklyItem[] = [];

  const currStart = new Date(startISO);
  const currEnd = new Date(endISO);
  const rangeDays = Math.ceil((currEnd.getTime() - currStart.getTime()) / (1000 * 60 * 60 * 24));
  const weekStep = Math.max(7, Math.ceil(rangeDays / 4));

  let weekPointer = new Date(currStart);
  let weekIndex = 1;

  while (weekPointer < currEnd) {
    const nextWeek = new Date(Math.min(currEnd.getTime(), weekPointer.getTime() + weekStep * 24 * 60 * 60 * 1000));
    
    // Sessões COM check-in na semana
    const count = attendedAppointments.filter((app) => {
      const appDate = new Date(app.starts_at);
      return appDate >= weekPointer && appDate < nextWeek;
    }).length;

    // Novos pacientes na semana = 1º check-in na recepção caiu na semana
    // (cadastro sem check-in é lead, não paciente).
    const newCount = allPats.filter((p) => {
      const firstCheckin = checkinIndex.firstCheckinAt.get(p.id);
      if (!firstCheckin) return false;
      const cdate = new Date(firstCheckin);
      return cdate >= weekPointer && cdate < nextWeek;
    }).length;

    const startLabel = weekPointer.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
    const weekLabel = `Semana ${weekIndex} (${startLabel})`;

    weeklyVolume.push({
      weekLabel,
      count,
      startDate: weekPointer.toISOString(),
      endDate: nextWeek.toISOString(),
    });

    newPatientsWeekly.push({
      weekLabel,
      newCount,
    });

    weekPointer = nextWeek;
    weekIndex++;
  }

  return { weeklyVolume, newPatientsWeekly };
}

export function buildBillingTotals(items: Rows<"billingItems">) {
  const totalCobrancas = items.length;
  let valorTotalCobrancas = 0;
  let valorRecebido = 0;
  let valorPendente = 0;

  for (const item of items) {
    const val = Number(item.amount || 0);
    valorTotalCobrancas += val;
    if (item.status === "pago" || item.paid_at != null) {
      valorRecebido += val;
    } else {
      valorPendente += val;
    }
  }

  return { totalCobrancas, valorTotalCobrancas, valorRecebido, valorPendente };
}

  // Baseado em volume real de eventos tratados ponta-a-ponta pelos bots Twilio no
  // período, sem intervenção humana — não numa proporção fixa por agendamento.
  // Tempos manuais estimados por evento (contexto de recepção de clínica):
  //   - pré-cadastro (lib/registration-drafts-ingest.ts): ~4min digitando dados
  //     manualmente a partir de foto de documento (nome/CPF/nascimento/responsável/convênio)
  //   - FAQ (lib/twilio-faq-bot.ts): ~2min respondendo dúvida por WhatsApp
  //   - intake de convênio (lib/twilio-intake-bot.ts): ~10min coletando laudo/guia
  //     por telefone e oferecendo horários manualmente
  const MIN_PER_DRAFT_AUTOMATED = 4;
  const MIN_PER_FAQ_RESOLVED = 2;
  const MIN_PER_INTAKE_SCHEDULED = 10;
export function estimateHoursSaved(draftsAutomated: number, faqResolved: number, intakeScheduled: number) {
  return Math.round(
    (draftsAutomated * MIN_PER_DRAFT_AUTOMATED + faqResolved * MIN_PER_FAQ_RESOLVED + intakeScheduled * MIN_PER_INTAKE_SCHEDULED) / 60,
  );
}

type AttendanceRow = { handled_by: string | null; humano_resposta_min_uteis: number | null };

function summarizeAttendances(rows: AttendanceRow[]) {
  const botOnly = rows.filter((r) => r.handled_by === "bot").length;
  const waits = rows
    .flatMap((r) => (r.humano_resposta_min_uteis == null ? [] : [Number(r.humano_resposta_min_uteis)]))
    .sort((a, b) => a - b);
  const mid = (waits.length - 1) / 2;
  return {
    total: rows.length,
    botOnly,
    botPct: rows.length > 0 ? Math.round((botOnly / rows.length) * 100) : null,
    // Mediana: um atendimento que esperou a noite toda não distorce o número.
    humanMedianMin: waits.length > 0 ? Math.round((waits[Math.floor(mid)] + waits[Math.ceil(mid)]) / 2) : null,
    humanSamples: waits.length,
  };
}

export function buildBotAttendanceStat(current: AttendanceRow[], previous: AttendanceRow[]): BotAttendanceStat {
  const prev = summarizeAttendances(previous);
  return {
    ...summarizeAttendances(current),
    prevBotPct: prev.botPct,
    prevHumanMedianMin: prev.humanMedianMin,
    metaMin: 15,
  };
}

export function buildHourlyFlow(attendedAppointments: { checkin_at: string | null }[]) {
  const hourlyMap = new Map<number, number>();
  for (let h = 8; h <= 18; h++) {
    hourlyMap.set(h, 0);
  }

  // Só check-ins reais, no horário civil da clínica. Antes caía no horário
  // agendado quando não havia check-in e usava getHours() (UTC na Vercel),
  // deslocando o gráfico em 3h.
  for (const app of attendedAppointments) {
    const hour = hourInTimeZone(app.checkin_at!, CLINIC_TIMEZONE);
    if (hour >= 8 && hour <= 18) {
      hourlyMap.set(hour, (hourlyMap.get(hour) ?? 0) + 1);
    }
  }

  let maxCheckins = 0;
  let peakHour = 8;
  for (const [h, cnt] of hourlyMap.entries()) {
    if (cnt > maxCheckins) {
      maxCheckins = cnt;
      peakHour = h;
    }
  }

  const hourlyFlow: HourlyFlowItem[] = [];
  for (let h = 8; h <= 18; h++) {
    const checkinCount = hourlyMap.get(h) ?? 0;
    hourlyFlow.push({
      hour: h,
      label: `${String(h).padStart(2, "0")}:00`,
      checkinCount,
      isPeak: h === peakHour && maxCheckins > 0,
    });
  }
  const peakHourLabel = maxCheckins > 0 ? `${String(peakHour).padStart(2, "0")}:00` : "08:00";

  return { hourlyFlow, peakHourLabel };
}

export function buildLiveRooms(liveAppointments: Rows<"liveAppointmentsData">, rooms: Rows<"roomsList">): LiveRoomItem[] {
  const liveRoomCounts = new Map<string, number>();
  for (const app of liveAppointments) {
    if (app.room_id) {
      liveRoomCounts.set(app.room_id, (liveRoomCounts.get(app.room_id) ?? 0) + 1);
    }
  }

  const liveRoomsRaw: LiveRoomItem[] = rooms.map((r) => {
    const activePatientsCount = liveRoomCounts.get(r.id) ?? 0;
    const capacity = r.capacity || 1;
    const occupancyStatus: "livre" | "movimentada" | "lotada" =
      activePatientsCount === 0
        ? "livre"
        : activePatientsCount >= capacity
          ? "lotada"
          : "movimentada";

    return {
      roomId: r.id,
      roomName: r.name,
      isEvaluationRoom: r.is_evaluation_room,
      activePatientsCount,
      capacity,
      occupancyStatus,
    };
  });

  liveRoomsRaw.sort((a, b) => b.activePatientsCount - a.activePatientsCount);
  return liveRoomsRaw.slice(0, 8);
}
