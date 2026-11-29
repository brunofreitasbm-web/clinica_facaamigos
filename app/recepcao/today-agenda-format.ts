import { computeAppointmentUiState, UI_STATE_LABEL, type AppointmentUiState } from "@/lib/appointment-ui-state";
import { APPOINTMENT_STATUS_STYLE } from "@/lib/appointment-status-style";
import { CLINIC_TIMEZONE } from "@/lib/constants";
import type { TodaySession } from "./today-agenda-types";

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: CLINIC_TIMEZONE,
  });
}

export function durationLabel(startsAt: string, endsAt: string): string {
  const minutes = Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60_000);
  return `${minutes}min`;
}

export function uiStateOf(s: TodaySession): AppointmentUiState {
  return computeAppointmentUiState(s);
}

export function statusDisplay(s: TodaySession): { label: string; tagClass: string } {
  if (s.status === "agendada" || s.status === "confirmada") {
    const state = uiStateOf(s);
    return { label: UI_STATE_LABEL[state], tagClass: APPOINTMENT_STATUS_STYLE[s.status]?.tagClass ?? "st-agendada" };
  }
  const style = APPOINTMENT_STATUS_STYLE[s.status];
  return { label: style?.label ?? s.status, tagClass: style?.tagClass ?? "st-cancelada" };
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "—";
}
