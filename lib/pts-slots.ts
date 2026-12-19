// Utilitário de fatiamento de disponibilidade do paciente em sessões.
// Convênio: 40 min. Particular: 60 min (lib/session-duration-pure.ts).
import { INSURANCE_SESSION_DURATION_MINUTES, sliceSlots } from "./session-duration-pure.ts";

type ShiftType = "MANHA" | "TARDE" | "NOITE";

const SHIFT_WINDOWS: Record<ShiftType, [string, string]> = {
  MANHA: ["08:00", "12:00"],
  TARDE: ["13:00", "17:00"],
  NOITE: ["17:00", "21:00"],
};

/**
 * Converte um turno (Manhã: 08-12h, Tarde: 13-17h, Noite: 17-21h)
 * em slots discretos com a duração da sessão do paciente.
 */
export function generateSlotsForShift(shift: ShiftType, durationMinutes: number = INSURANCE_SESSION_DURATION_MINUTES): string[] {
  const [start, end] = SHIFT_WINDOWS[shift];
  return sliceSlots(start, end, durationMinutes);
}

/** Slots de 40 min (convênio). Mantido para quem ainda não sabe o tipo do paciente. */
export function generate40MinSlotsForShift(shift: ShiftType): string[] {
  return generateSlotsForShift(shift, INSURANCE_SESSION_DURATION_MINUTES);
}
