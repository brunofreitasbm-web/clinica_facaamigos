export type VisibleSurveyPrompt = "nps" | "quarterly" | null;

/**
 * Evita sobreposição de pesquisas na home do Portal da Família.
 * Quando há uma pesquisa NPS pendente (evento ou mensal), ela tem prioridade sobre a pesquisa trimestral.
 */
export function pickVisibleSurveyPrompt(input: {
  hasPendingNps: boolean;
  hasPendingQuarterly: boolean;
}): VisibleSurveyPrompt {
  if (input.hasPendingNps) return "nps";
  if (input.hasPendingQuarterly) return "quarterly";
  return null;
}
