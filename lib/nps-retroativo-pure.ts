// Quem recebe o disparo retroativo da pesquisa de espaço e equipe.
// Sem dependências: o servidor carrega as linhas e esta função decide.
import { pickFinancialOrFirst } from "./financial-guardian.ts";

export type RetroPatient = { id: string; full_name: string | null; status: string | null };
export type RetroGuardian = {
  id: string;
  patient_id: string;
  full_name: string | null;
  phone: string | null;
  is_financial?: boolean | null;
};
/** Origem: avaliação realizada ou anamnese concluída. */
export type RetroOrigin = { patient_id: string; at: string; kind: "avaliacao" | "anamnese"; appointment_id?: string | null };
export type RetroSurvey = { id: string; patient_id: string; responded_at: string | null };

export type RetroItem = {
  patientId: string;
  patientName: string;
  patientStatus: string | null;
  guardianId: string;
  guardianName: string;
  phone: string;
  origin: "avaliacao" | "anamnese";
  originAt: string;
  appointmentId: string | null;
  /** nunca = ainda não recebeu; reenvio = recebeu e não respondeu. */
  tipo: "nunca" | "reenvio";
  surveyId: string | null;
};

export type RetroSkipReason = "sem_responsavel" | "sem_telefone" | "ja_respondeu";
export type RetroSkipped = { patientId: string; patientName: string; reason: RetroSkipReason };

export const RETRO_SKIP_TEXT: Record<RetroSkipReason, string> = {
  sem_responsavel: "Sem responsável cadastrado. Cadastre um responsável.",
  sem_telefone: "Responsável sem telefone. Informe um telefone.",
  ja_respondeu: "Já respondeu a pesquisa.",
};

export function digitsOnly(phone: string | null | undefined): string {
  return (phone ?? "").replace(/\D/g, "");
}

export function selectNpsRetroEligible(input: {
  patients: readonly RetroPatient[];
  guardians: readonly RetroGuardian[];
  origins: readonly RetroOrigin[];
  surveys: readonly RetroSurvey[];
}): { eligible: RetroItem[]; skipped: RetroSkipped[] } {
  const patientById = new Map(input.patients.map((p) => [p.id, p]));

  // Origem mais recente por paciente (avaliação e anamnese viram um item só).
  const latest = new Map<string, RetroOrigin>();
  for (const o of input.origins) {
    const cur = latest.get(o.patient_id);
    if (!cur || o.at > cur.at) latest.set(o.patient_id, o);
  }
  // Para vincular a linha de NPS à avaliação, prefere uma avaliação se houver.
  const evalAppt = new Map<string, string>();
  for (const o of input.origins) {
    if (o.kind === "avaliacao" && o.appointment_id && !evalAppt.has(o.patient_id)) evalAppt.set(o.patient_id, o.appointment_id);
  }

  const guardiansBy = new Map<string, RetroGuardian[]>();
  for (const g of input.guardians) {
    const list = guardiansBy.get(g.patient_id) ?? [];
    list.push(g);
    guardiansBy.set(g.patient_id, list);
  }
  const surveysBy = new Map<string, RetroSurvey[]>();
  for (const s of input.surveys) {
    const list = surveysBy.get(s.patient_id) ?? [];
    list.push(s);
    surveysBy.set(s.patient_id, list);
  }

  const eligible: RetroItem[] = [];
  const skipped: RetroSkipped[] = [];

  for (const [patientId, origin] of latest) {
    const patient = patientById.get(patientId);
    if (!patient) continue;
    const name = patient.full_name?.trim() || "Paciente";
    const surveys = surveysBy.get(patientId) ?? [];

    if (surveys.some((s) => s.responded_at)) {
      skipped.push({ patientId, patientName: name, reason: "ja_respondeu" });
      continue;
    }
    const all = guardiansBy.get(patientId) ?? [];
    if (all.length === 0) {
      skipped.push({ patientId, patientName: name, reason: "sem_responsavel" });
      continue;
    }
    // Prefere o financeiro; se ele não tem telefone, usa o primeiro que tenha.
    const withPhone = all.filter((g) => digitsOnly(g.phone).length >= 10);
    const guardian = pickFinancialOrFirst(withPhone);
    if (!guardian) {
      skipped.push({ patientId, patientName: name, reason: "sem_telefone" });
      continue;
    }
    const pending = surveys[0] ?? null;
    eligible.push({
      patientId,
      patientName: name,
      patientStatus: patient.status,
      guardianId: guardian.id,
      guardianName: guardian.full_name?.trim() || "Responsável",
      phone: guardian.phone as string,
      origin: origin.kind,
      originAt: origin.at,
      appointmentId: evalAppt.get(patientId) ?? null,
      tipo: pending ? "reenvio" : "nunca",
      surveyId: pending?.id ?? null,
    });
  }

  eligible.sort((a, b) => (a.tipo === b.tipo ? (a.originAt < b.originAt ? 1 : -1) : a.tipo === "nunca" ? -1 : 1));
  return { eligible, skipped };
}

/** Telefone para a tela: só os 4 últimos dígitos. */
export function maskPhone(phone: string): string {
  const d = digitsOnly(phone);
  return d.length >= 4 ? `(••) •••••-${d.slice(-4)}` : "—";
}

/** Envio só entre 8h e 20h (horário de Brasília). */
export function isSendWindowOpen(date: Date, timeZone = "America/Sao_Paulo"): boolean {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone }).format(date));
  return hour >= 8 && hour < 20;
}
