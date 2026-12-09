// Disponibilidade da família colhida na devolutiva. Lógica pura (sem alias @/) para rodar direto no Node.

export const FAMILY_DAYS = ["SEG", "TER", "QUA", "QUI", "SEX", "SAB"] as const;
export const FAMILY_SHIFTS = ["MANHA", "TARDE", "NOITE"] as const;
export type FamilyDay = (typeof FAMILY_DAYS)[number];
export type FamilyShift = (typeof FAMILY_SHIFTS)[number];

export const DAY_LABEL: Record<FamilyDay, string> = { SEG: "Seg", TER: "Ter", QUA: "Qua", QUI: "Qui", SEX: "Sex", SAB: "Sáb" };
export const SHIFT_LABEL: Record<FamilyShift, string> = { MANHA: "Manhã", TARDE: "Tarde", NOITE: "Noite" };

export type FamilyAvailability = { days: FamilyDay[]; shifts: FamilyShift[] };
export type AvailabilityResult = { ok: true; value: FamilyAvailability } | { ok: false; error: string };

/** Valida, tira repetidos e ordena na ordem da semana/do dia. */
export function normalizeAvailability(days: unknown, shifts: unknown): AvailabilityResult {
  const d = Array.isArray(days) ? days : [];
  const s = Array.isArray(shifts) ? shifts : [];
  if (d.some((x) => !FAMILY_DAYS.includes(x)) || s.some((x) => !FAMILY_SHIFTS.includes(x))) {
    return { ok: false, error: "Disponibilidade inválida. Recarregue a página e marque de novo." };
  }
  if (d.length === 0) return { ok: false, error: "Marque ao menos um dia da semana." };
  if (s.length === 0) return { ok: false, error: "Marque ao menos um turno." };
  return {
    ok: true,
    value: {
      days: FAMILY_DAYS.filter((x) => d.includes(x)),
      shifts: FAMILY_SHIFTS.filter((x) => s.includes(x)),
    },
  };
}

/** Texto curto para a tela: "Seg, Qua e Sex · Manhã e Tarde". */
export function describeAvailability(a: FamilyAvailability): string {
  const join = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);
  return `${join(a.days.map((d) => DAY_LABEL[d]))} · ${join(a.shifts.map((s) => SHIFT_LABEL[s]))}`;
}

/**
 * Confere uma linha da grade do PTS contra a disponibilidade travada.
 * Devolve a mensagem de erro, ou null se a linha cabe na disponibilidade.
 */
export function checkRowFitsAvailability(row: { dias?: string[]; turno?: string }, a: FamilyAvailability): string | null {
  const outDay = (row.dias ?? []).find((d) => !a.days.includes(d as FamilyDay));
  if (outDay) return `A família não tem disponibilidade em ${DAY_LABEL[outDay as FamilyDay] ?? outDay}. Escolha só os dias combinados na devolutiva.`;
  if (row.turno && !a.shifts.includes(row.turno as FamilyShift)) {
    return `A família não tem disponibilidade no turno ${SHIFT_LABEL[row.turno as FamilyShift] ?? row.turno}. Escolha um turno combinado na devolutiva.`;
  }
  return null;
}
