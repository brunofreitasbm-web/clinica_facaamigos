export const FAMILY_MOOD_OPTIONS = [
  { value: "alegre", label: "Alegre e tranquilo" },
  { value: "concentrado", label: "Focado nas atividades" },
  { value: "sensivel", label: "Mais sensível — recebeu acolhimento" },
] as const;

export type FamilyMood = (typeof FAMILY_MOOD_OPTIONS)[number]["value"];

export const FAMILY_MOOD_LABEL: Record<FamilyMood, string> = Object.fromEntries(
  FAMILY_MOOD_OPTIONS.map((o) => [o.value, o.label]),
) as Record<FamilyMood, string>;

export const FAMILY_ENGAGEMENT_OPTIONS = [
  { value: "alto", label: "Muito participativo" },
  { value: "moderado", label: "Participou bem" },
  { value: "sensivel", label: "Dia mais tranquilo / sensível" },
] as const;

export type FamilyEngagement = (typeof FAMILY_ENGAGEMENT_OPTIONS)[number]["value"];

export const FAMILY_ENGAGEMENT_LABEL: Record<FamilyEngagement, string> = Object.fromEntries(
  FAMILY_ENGAGEMENT_OPTIONS.map((o) => [o.value, o.label]),
) as Record<FamilyEngagement, string>;

export const FAMILY_HIGHLIGHT_PRESETS = [
  "Brincou super bem nas atividades de hoje.",
  "Teve ótima comunicação e interação durante a sessão.",
  "Conseguiu seguir a rotina com calma e tranquilidade.",
  "Topou experimentar uma atividade nova hoje!",
] as const;

export const MAX_HIGHLIGHT_LENGTH = 240;

export function isValidFamilyMood(raw: string | null | undefined): raw is FamilyMood {
  return Boolean(raw && FAMILY_MOOD_OPTIONS.some((o) => o.value === raw));
}

export function isValidFamilyEngagement(raw: string | null | undefined): raw is FamilyEngagement {
  return Boolean(raw && FAMILY_ENGAGEMENT_OPTIONS.some((o) => o.value === raw));
}

/** Pré-sugere o engajamento em linguagem de pais a partir da escala clínica 1–5. */
export function suggestFamilyEngagement(presence: number | null | undefined): FamilyEngagement {
  if (presence != null && presence >= 4) return "alto";
  if (presence === 3) return "moderado";
  if (presence != null && presence <= 2) return "sensivel";
  return "moderado";
}

export function validateFamilySummaryInput(input: {
  mood: string | null | undefined;
  engagement: string | null | undefined;
  highlight: string | null | undefined;
}):
  | { ok: true; data: { mood: FamilyMood; engagement: FamilyEngagement; highlight: string } }
  | { ok: false; error: string } {
  if (!isValidFamilyMood(input.mood)) {
    return { ok: false, error: "Escolha como a criança ficou na sessão." };
  }
  if (!isValidFamilyEngagement(input.engagement)) {
    return { ok: false, error: "Escolha o nível de participação da sessão." };
  }
  const highlight = (input.highlight ?? "").trim();
  if (highlight.length < 3) {
    return { ok: false, error: "Escolha ou escreva um destaque positivo (mínimo 3 caracteres)." };
  }
  if (highlight.length > MAX_HIGHLIGHT_LENGTH) {
    return { ok: false, error: `Destaque muito longo (máximo ${MAX_HIGHLIGHT_LENGTH} caracteres).` };
  }
  return { ok: true, data: { mood: input.mood, engagement: input.engagement, highlight } };
}
