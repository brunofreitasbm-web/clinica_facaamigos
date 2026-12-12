/**
 * Estado atual da ficha a partir das entradas (append-only): a última entrada
 * de cada item vale; entradas anteriores ficam só no histórico.
 */
interface PlaygroundEntryLike {
  kind: "item" | "evolution";
  protocolItemId: string | null;
  /** `null` = o item foi limpo pelo terapeuta (volta a "não observado"). */
  score: number | null;
  savedAt: string;
}

export function latestItemEntries<T extends PlaygroundEntryLike>(entries: T[]): Map<string, T> {
  const sorted = [...entries]
    .filter((e) => e.kind === "item" && e.protocolItemId)
    .sort((a, b) => new Date(a.savedAt).getTime() - new Date(b.savedAt).getTime());
  const latest = new Map<string, T>();
  for (const e of sorted) latest.set(e.protocolItemId as string, e);
  return latest;
}

/**
 * Snapshot de `protocol_assessments.scores` na conclusão. Itens sem resposta
 * (nunca preenchidos ou limpos) ficam de fora: "não observado" não vira 0.
 */
export function buildSnapshotScores<T extends PlaygroundEntryLike>(entries: T[]): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const [itemId, entry] of latestItemEntries(entries)) {
    if (entry.score !== null) scores[itemId] = entry.score;
  }
  return scores;
}

/** Um registro oficial por protocolo: separa as notas pelo protocolo de cada item. */
export function groupScoresByProtocol(
  scores: Record<string, number>,
  protocolByItem: ReadonlyMap<string, string>,
): Map<string, Record<string, number>> {
  const groups = new Map<string, Record<string, number>>();
  for (const [itemId, score] of Object.entries(scores)) {
    const protocolId = protocolByItem.get(itemId);
    if (!protocolId) continue;
    const group = groups.get(protocolId) ?? {};
    group[itemId] = score;
    groups.set(protocolId, group);
  }
  return groups;
}
