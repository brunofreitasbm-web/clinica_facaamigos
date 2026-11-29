import { computeAppointmentUiState } from "@/lib/appointment-ui-state";
import { buildTrailEvents } from "@/lib/agenda-trail";
import { APPOINTMENT_STATUS_STYLE } from "@/lib/appointment-status-style";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import type { DayAppointment } from "./home-day-sessions";

// ── Salas agora — quem está fisicamente na sala (checkin sem checkout);
// sem ninguém no local, mostra a próxima sessão já em curso no horário.
export function buildRoomsNow(rooms: { id: string; name: string }[] | null, appointments: DayAppointment[], now: Date) {
  return (rooms ?? []).map((room) => {
    const roomAppointments = appointments.filter((a) => a.roomId === room.id);
    // Só ocupa a sala quem está com sessão viva: cancelada/falta/realizada
    // libera, mesmo que o check-in tenha sido registrado antes.
    const inRoom = roomAppointments.find((a) => {
      const ui = computeAppointmentUiState(a);
      return ui === "na_recepcao" || ui === "em_atendimento";
    });
    const scheduledNow =
      inRoom ??
      roomAppointments.find(
        (a) =>
          (a.status === "agendada" || a.status === "confirmada") &&
          new Date(a.startsAt) <= now &&
          now < new Date(a.endsAt),
      );
    return {
      id: room.id,
      name: room.name,
      who: scheduledNow ? `${scheduledNow.patientName} · ${scheduledNow.therapistName}` : "Livre",
    };
  });
}

// ── Rastro do dia — trilha de atividade derivada dos timestamps de cada
// sessão de hoje (confirmação/check-in/check-out/cancelamento). Não existe
// uma tabela `audit_log` genérica ainda no schema; quando houver, trocar
// esta derivação por uma consulta a ela.
export function buildDayLog(appointments: DayAppointment[]) {
  const logEvents = buildTrailEvents(
    appointments,
    (status) => APPOINTMENT_STATUS_STYLE[status]?.label ?? status,
    CLINIC_TIMEZONE,
  );
  return logEvents.slice(0, 8).map((e) => ({
    t: new Date(e.at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: CLINIC_TIMEZONE }),
    msg: e.msg,
  }));
}
