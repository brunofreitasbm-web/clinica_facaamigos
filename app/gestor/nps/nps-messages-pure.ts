import { CLINIC_TIMEZONE } from "@/lib/constants";
import { normalizeFeedbackToNps10 } from "@/lib/family-feedback";

export type NpsStarRating = 1 | 2 | 3 | 4 | 5;

export type NpsMessageSource = "evaluation" | "devolutiva" | "mensal" | "portal_avalie";

export type NpsMessageItem = {
  id: string;
  surveyId: string | null;
  source: NpsMessageSource;
  sourceLabel: string;
  patientName: string;
  guardianName: string | null;
  stars: NpsStarRating | null;
  rawScore: number | null;
  scale: "1-5" | "0-10" | "categorias";
  message: string;
  dateISO: string;
  dateLabel: string;
  alertStatus: string | null;
};

export type RawNpsSurveyMessage = {
  id: string;
  score: number | null;
  trigger_type: string | null;
  feedback_text: string | null;
  responded_at: string | null;
  alert_status?: string | null;
  patients?: { full_name: string | null } | { full_name: string | null }[] | null;
  guardians?: { full_name: string | null } | { full_name: string | null }[] | null;
};

export type RawFamilyFeedbackMessage = {
  id: string;
  category_ratings: Record<string, string> | null;
  comments: string | null;
  created_at: string;
  patients?: { full_name: string | null } | { full_name: string | null }[] | null;
  guardians?: { full_name: string | null } | { full_name: string | null }[] | null;
};

const SOURCE_LABELS: Record<NpsMessageSource, string> = {
  evaluation: "Avaliação",
  devolutiva: "Devolutiva",
  mensal: "NPS Mensal",
  portal_avalie: "Portal Avalie",
};

function firstRel<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/** Converte nota 0-10 para equivalente 1-5 estrelas para permitir filtro único por estrela. */
export function score10ToStars(score10: number): NpsStarRating {
  const clamped = Math.max(0, Math.min(10, score10));
  const rounded = Math.round(1 + (clamped / 10) * 4);
  return Math.max(1, Math.min(5, rounded)) as NpsStarRating;
}

function toStarRating(score: number | null, isMensal: boolean): NpsStarRating | null {
  if (score == null || Number.isNaN(score)) return null;
  if (isMensal) return score10ToStars(score);
  const rounded = Math.round(score);
  if (rounded < 1 || rounded > 5) return null;
  return rounded as NpsStarRating;
}

function formatDatePtBr(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: CLINIC_TIMEZONE });
}

function normalizeTriggerSource(triggerType: string | null): NpsMessageSource {
  if (triggerType === "devolutiva") return "devolutiva";
  if (triggerType === "mensal") return "mensal";
  return "evaluation";
}

/**
 * Unifica todas as mensagens de satisfação/NPS recebidas de qualquer estrela ou nota
 * (pesquisas 1-5 estrelas, NPS mensal 0-10 e comentários do Portal Avalie),
 * ordenadas da mais recente para a mais antiga.
 */
export function buildNpsMessages(
  surveys: RawNpsSurveyMessage[],
  familyFeedbacks: RawFamilyFeedbackMessage[],
): NpsMessageItem[] {
  const items: NpsMessageItem[] = [];

  for (const s of surveys) {
    const text = (s.feedback_text ?? "").trim();
    if (!text || !s.responded_at) continue;

    const source = normalizeTriggerSource(s.trigger_type);
    const isMensal = source === "mensal";
    const patient = firstRel(s.patients);
    const guardian = firstRel(s.guardians);

    items.push({
      id: `nps:${s.id}`,
      surveyId: s.id,
      source,
      sourceLabel: SOURCE_LABELS[source],
      patientName: patient?.full_name?.trim() || "Paciente",
      guardianName: guardian?.full_name?.trim() || null,
      stars: toStarRating(s.score, isMensal),
      rawScore: s.score,
      scale: isMensal ? "0-10" : "1-5",
      message: text,
      dateISO: s.responded_at,
      dateLabel: formatDatePtBr(s.responded_at),
      alertStatus: s.alert_status ?? null,
    });
  }

  for (const f of familyFeedbacks) {
    const text = (f.comments ?? "").trim();
    if (!text) continue;

    const patient = firstRel(f.patients);
    const guardian = firstRel(f.guardians);
    const normalized10 = normalizeFeedbackToNps10(f.category_ratings ?? {});

    items.push({
      id: `feedback:${f.id}`,
      surveyId: null,
      source: "portal_avalie",
      sourceLabel: SOURCE_LABELS.portal_avalie,
      patientName: patient?.full_name?.trim() || "Paciente",
      guardianName: guardian?.full_name?.trim() || null,
      stars: normalized10 != null ? score10ToStars(normalized10) : null,
      rawScore: normalized10 != null ? Math.round(normalized10 * 10) / 10 : null,
      scale: "categorias",
      message: text,
      dateISO: f.created_at,
      dateLabel: formatDatePtBr(f.created_at),
      alertStatus: null,
    });
  }

  items.sort((a, b) => new Date(b.dateISO).getTime() - new Date(a.dateISO).getTime());
  return items;
}

export function filterNpsMessagesByStar(
  items: NpsMessageItem[],
  starFilter: NpsStarRating | "all",
): NpsMessageItem[] {
  if (starFilter === "all") return items;
  return items.filter((item) => item.stars === starFilter);
}

export function countNpsMessagesByStar(items: NpsMessageItem[]): Record<NpsStarRating, number> {
  const counts: Record<NpsStarRating, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const item of items) {
    if (item.stars != null) {
      counts[item.stars] += 1;
    }
  }
  return counts;
}
