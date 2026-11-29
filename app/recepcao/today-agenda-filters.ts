import type { GuardianContact, TodaySession } from "./today-agenda-types";
import { uiStateOf } from "./today-agenda-format";

export type FilterKey = "todas" | "aConfirmar" | "emAtendimento" | "faltas";
export type GroupMode = "lista" | "profissional" | "sala";

export type AdvancedSelection = {
  therapistIds: Set<string>;
  disciplines: Set<string>;
  guiaStatus: Set<string>;
  turnos: Set<string>;
};

export const GUIA_STATUS_OPTIONS = [
  { id: "com_guia", label: "Com Guia / Autorização" },
  { id: "sem_guia", label: "Pendente de Guia" },
];

export const TURNO_OPTIONS = [
  { id: "manha", label: "Manhã (até 12h)" },
  { id: "tarde", label: "Tarde (12h às 18h)" },
  { id: "noite", label: "Noite (após 18h)" },
];

export function toggleInSet<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

export function buildTherapistOptions(sessions: TodaySession[]) {
  const map = new Map<string, string>();
  for (const s of sessions) map.set(s.therapistId, s.therapistName);
  return Array.from(map.entries())
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function buildDisciplineOptions(sessions: TodaySession[]) {
  const set = new Set<string>();
  for (const s of sessions) if (s.discipline) set.add(s.discipline);
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function countByFilter(sessions: TodaySession[]) {
  let aConfirmar = 0;
  let emAtendimento = 0;
  let faltas = 0;
  for (const s of sessions) {
    const state = uiStateOf(s);
    if (s.status === "agendada") aConfirmar += 1;
    if (state === "na_recepcao" || state === "em_atendimento") emAtendimento += 1;
    if (s.status === "falta_familia") faltas += 1;
  }
  return { todas: sessions.length, aConfirmar, emAtendimento, faltas };
}

function matchesQuickFilter(s: TodaySession, filter: FilterKey): boolean {
  if (filter === "aConfirmar" && s.status !== "agendada") return false;
  if (filter === "emAtendimento") {
    const state = uiStateOf(s);
    if (state !== "na_recepcao" && state !== "em_atendimento") return false;
  }
  if (filter === "faltas" && s.status !== "falta_familia") return false;
  return true;
}

function matchesSearch(s: TodaySession, search: string, guardians: GuardianContact[]): boolean {
  const q = search.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, "");
  const matchPatient = s.patientName.toLowerCase().includes(q);
  const matchTherapist = s.therapistName.toLowerCase().includes(q);
  const matchDiscipline = s.discipline.toLowerCase().includes(q);
  const matchGuardianName = guardians.some((g) => g.fullName.toLowerCase().includes(q));
  const matchGuardianPhone = qDigits.length > 0 && guardians.some((g) => g.phone.replace(/\D/g, "").includes(qDigits));
  return matchPatient || matchTherapist || matchDiscipline || matchGuardianName || matchGuardianPhone;
}

function matchesAdvanced(s: TodaySession, sel: AdvancedSelection): boolean {
  if (sel.therapistIds.size && !sel.therapistIds.has(s.therapistId)) return false;
  if (sel.disciplines.size && !sel.disciplines.has(s.discipline)) return false;
  if (sel.guiaStatus.size) {
    const hasGuia = Boolean(s.authorizationId);
    if (sel.guiaStatus.has("com_guia") && !sel.guiaStatus.has("sem_guia") && !hasGuia) return false;
    if (sel.guiaStatus.has("sem_guia") && !sel.guiaStatus.has("com_guia") && hasGuia) return false;
  }
  if (sel.turnos.size) {
    const hour = new Date(s.startsAt).getHours();
    let turno = "tarde";
    if (hour < 12) turno = "manha";
    else if (hour >= 18) turno = "noite";
    if (!sel.turnos.has(turno)) return false;
  }
  return true;
}

export function filterSessions(
  sessions: TodaySession[],
  filter: FilterKey,
  search: string,
  selection: AdvancedSelection,
  guardiansByPatient: Record<string, GuardianContact[]>,
): TodaySession[] {
  return sessions.filter((s) => {
    if (!matchesQuickFilter(s, filter)) return false;
    if (search.trim() && !matchesSearch(s, search, guardiansByPatient[s.patientId] ?? [])) return false;
    return matchesAdvanced(s, selection);
  });
}

export function groupByTherapist(sessions: TodaySession[]) {
  const byTherapist = new Map<string, { therapistName: string; sessions: TodaySession[] }>();
  for (const s of sessions) {
    const entry = byTherapist.get(s.therapistId) ?? { therapistName: s.therapistName, sessions: [] };
    entry.sessions.push(s);
    byTherapist.set(s.therapistId, entry);
  }
  return Array.from(byTherapist.values()).sort((a, b) => a.therapistName.localeCompare(b.therapistName));
}
