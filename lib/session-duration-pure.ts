// Duração da sessão por tipo de atendimento. PURO (sem alias `@/`) para rodar em node --test.
//
// Regra do dono do projeto (19/12/2026):
//  - Particular: toda sessão dura 1 hora (60 min), em qualquer terapia.
//  - Convênio (plano de saúde): vale a duração do tipo de atendimento
//    (40 min; Psicoterapia/Psicologia 30 min), como antes.
//  - Treino ABA é um bloco de turma (3 × 40 min) e não muda.

export const PARTICULAR_SESSION_DURATION_MINUTES = 60;
export const INSURANCE_SESSION_DURATION_MINUTES = 40;

export type InsuranceRowForDuration = { is_private?: boolean | null; insurer_id?: string | null };

/**
 * Paciente é particular quando o operador marcou "é particular" e não há
 * convênio identificado (convênio identificado ganha, igual à pílula do plano).
 */
export function isParticularCoverage(rows: InsuranceRowForDuration[] | null | undefined): boolean {
  const list = rows ?? [];
  if (list.some((r) => !r.is_private && r.insurer_id)) return false;
  return list.some((r) => r.is_private === true);
}

export function sessionDurationMinutes(input: {
  isParticular: boolean;
  /** Duração cadastrada no tipo de atendimento (convênio). */
  typeDurationMinutes?: number | null;
  abaRole?: string | null;
}): number {
  if (input.abaRole === "treino") return input.typeDurationMinutes ?? 120;
  if (input.isParticular) return PARTICULAR_SESSION_DURATION_MINUTES;
  return input.typeDurationMinutes ?? INSURANCE_SESSION_DURATION_MINUTES;
}

/** Fatia uma janela HH:mm–HH:mm em sessões consecutivas ("08:00 - 08:40"). */
export function sliceSlots(startTime: string, endTime: string, durationMinutes: number): string[] {
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const slots: string[] = [];
  let cur = sh * 60 + (sm || 0);
  const end = eh * 60 + (em || 0);
  while (cur + durationMinutes <= end) {
    slots.push(`${fmt(cur)} - ${fmt(cur + durationMinutes)}`);
    cur += durationMinutes;
  }
  return slots;
}
