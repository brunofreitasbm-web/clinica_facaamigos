import type { Supa } from "@/lib/supa";

export const REINFORCER_REACTIONS = [
  { key: "rejeitou", label: "Aprendiz rejeitou", shortLabel: "Rejeitou", points: -1 },
  { key: "nao_reagiu", label: "Não reagiu ao item", shortLabel: "Não reagiu", points: 0 },
  { key: "pegou_30cm", label: "Pegou com distância de 30 cm", shortLabel: "Pegou (30 cm)", points: 1 },
  { key: "venceu_obstaculos", label: "Pegou vencendo obstáculos", shortLabel: "Venceu obstáculos", points: 1 },
  { key: "alegria_prazer", label: "Demonstrou alegria e prazer", shortLabel: "Alegria / prazer", points: 1 },
  { key: "pegou_novamente", label: "Pegou novamente quando retirado", shortLabel: "Pegou novamente", points: 1 },
  { key: "desagrado_retirado", label: "Expressou desagrado quando retirado", shortLabel: "Desagrado ao retirar", points: 2 },
  { key: "tentou_fora_alcance", label: "Tentou pegar quando fora do alcance", shortLabel: "Fora do alcance", points: 2 },
] as const;

export type ReinforcerReactionKey = (typeof REINFORCER_REACTIONS)[number]["key"];

const POINTS_BY_REACTION: Record<string, number> = Object.fromEntries(
  REINFORCER_REACTIONS.map((r) => [r.key, r.points]),
);

export type ReinforcerMagnitude =
  | "Não será reforçador (aversivo)"
  | "Sem interesse"
  | "Baixa magnitude"
  | "Boa magnitude"
  | "Alta magnitude";

export type ReinforcerItemEntry = {
  id: string;
  name: string;
  reactions: ReinforcerReactionKey[];
  total: number;
  magnitude: ReinforcerMagnitude;
};

export type ReinforcerAssessmentRecord = {
  id: string;
  assessedAt: string;
  assessedByName: string;
  items: ReinforcerItemEntry[];
  notes: string | null;
};

export function computeReinforcerTotal(reactions: readonly string[]): number {
  let total = 0;
  const unique = new Set(reactions);
  for (const key of unique) {
    total += POINTS_BY_REACTION[key] ?? 0;
  }
  return total;
}

export function classifyReinforcerMagnitude(total: number): ReinforcerMagnitude {
  if (total < 0) return "Não será reforçador (aversivo)";
  if (total === 0) return "Sem interesse";
  if (total <= 2) return "Baixa magnitude";
  if (total <= 4) return "Boa magnitude";
  return "Alta magnitude";
}

export function buildReinforcerHierarchies(items: readonly ReinforcerItemEntry[]): {
  reinforcers: ReinforcerItemEntry[];
  aversives: ReinforcerItemEntry[];
} {
  const named = items.filter((i) => i.name.trim().length > 0);
  const reinforcers = named
    .filter((i) => i.total > 0)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "pt-BR"));
  const aversives = named
    .filter((i) => i.total < 0)
    .sort((a, b) => a.total - b.total || a.name.localeCompare(b.name, "pt-BR"));
  return { reinforcers, aversives };
}

export function normalizeReinforcerItems(raw: unknown): ReinforcerItemEntry[] {
  if (!Array.isArray(raw)) return [];
  const validKeys = new Set<string>(REINFORCER_REACTIONS.map((r) => r.key));
  const result: ReinforcerItemEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    if (!name) continue;
    const rawReactions = Array.isArray(obj.reactions) ? obj.reactions : [];
    const reactions = [...new Set(rawReactions.filter((k): k is ReinforcerReactionKey => typeof k === "string" && validKeys.has(k)))];
    const total = computeReinforcerTotal(reactions);
    result.push({
      id: typeof obj.id === "string" && obj.id ? obj.id : `item-${i + 1}`,
      name,
      reactions,
      total,
      magnitude: classifyReinforcerMagnitude(total),
    });
  }
  return result;
}

export async function getPatientReinforcerAssessments(
  supabase: Supa,
  patientId: string,
): Promise<ReinforcerAssessmentRecord[]> {
  const { data } = await supabase
    .from("reinforcer_assessments")
    .select("id, assessed_at, items, notes, profiles!assessed_by(full_name)")
    .eq("patient_id", patientId)
    .order("assessed_at", { ascending: false })
    .limit(20);

  return (data ?? []).map((row) => {
    const assessor = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    return {
      id: row.id,
      assessedAt: row.assessed_at,
      assessedByName: assessor?.full_name ?? "—",
      items: normalizeReinforcerItems(row.items),
      notes: row.notes ?? null,
    };
  });
}
