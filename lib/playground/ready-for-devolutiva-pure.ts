/** Quantas avaliações (visitas preenchidas) liberam o aviso da devolutiva. */
export const READY_VISITS = 5;

export type ReadySeriesInput = {
  patientId: string;
  patientName: string;
  visitsDone: number;
  /** `patients.evaluations_completed_at` já preenchido = OK já dado. */
  okGiven: boolean;
};

export type ReadyChild = { patientId: string; patientName: string };

/**
 * Crianças com 5 avaliações feitas no Playground e sem OK do avaliador.
 * Uma criança aparece uma vez só, mesmo com mais de uma série.
 */
export function pickReadyForDevolutiva(rows: ReadySeriesInput[]): ReadyChild[] {
  const seen = new Map<string, ReadyChild>();
  for (const r of rows) {
    if (r.okGiven || r.visitsDone < READY_VISITS || seen.has(r.patientId)) continue;
    seen.set(r.patientId, { patientId: r.patientId, patientName: r.patientName });
  }
  return [...seen.values()].sort((a, b) => a.patientName.localeCompare(b.patientName, "pt-BR"));
}

export function readyBannerTitle(count: number): string {
  return count === 1
    ? "1 criança completou 5 avaliações no Playground"
    : `${count} crianças completaram 5 avaliações no Playground`;
}

/** Quem vê o balão: terapeuta avaliador e gestor (a supervisão não, por decisão da equipe). */
export function canSeeReadyDevolutivaBalloon(role: string | null | undefined, isEvaluator: boolean): boolean {
  return role === "gestor" || (role === "terapeuta" && isEvaluator);
}
