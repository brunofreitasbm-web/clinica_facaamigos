import { getProtocolScale, type ProtocolScale } from "../protocol-assessments.ts";
import { MEUS_PROGRESSOS_AREAS } from "../protocol-templates/meus_progressos.ts";

/**
 * Só o PDV precisa de um protocolo "padrão": a tela dele mostra um catálogo e uma
 * escala por vez. Na tela da clínica o terapeuta escolhe entre os protocolos ativos.
 */
export type ActivePlaygroundProtocol = {
  id: string;
  name: "vbmapp" | "meus_progressos";
  scale: ProtocolScale;
};

export type ProtocolCandidateRow = {
  id: string;
  name: string;
  active?: boolean | null;
  scale?: unknown;
};

/** VB-MAPP enquanto estiver ativo; depois, Meus Progressos. */
export function chooseActivePlaygroundProtocol(
  rows: readonly ProtocolCandidateRow[],
): ActivePlaygroundProtocol | null {
  for (const name of ["vbmapp", "meus_progressos"] as const) {
    const row = rows.find((r) => r.name === name && r.active !== false);
    if (row) return { id: row.id, name, scale: getProtocolScale(row.scale) };
  }
  return null;
}

/** Recorte de itens das séries antigas. Nível 0 (série sem nível) = protocolo inteiro. */
export function playgroundLevelFilter(
  protocolName: string,
  level: number,
): { kind: "all" } | { kind: "eq"; value: string } | { kind: "like"; value: string } {
  if (level === 0) return { kind: "all" };
  if (protocolName === "meus_progressos") {
    const area = MEUS_PROGRESSOS_AREAS[level - 1];
    return area ? { kind: "eq", value: area } : { kind: "all" };
  }
  return { kind: "like", value: `Nível ${level}%` };
}

/**
 * O PDV indexa os catálogos só pelo número do nível. Protocolos diferentes com o
 * mesmo nível ganham números distintos, senão uma criança recebe os itens da outra.
 */
export function assignCatalogKeys(
  pairs: readonly { protocolId: string; level: number }[],
): Map<string, number> {
  const keys = new Map<string, number>();
  const used = new Set<number>();
  for (const { protocolId, level } of pairs) {
    const id = `${protocolId}:${level}`;
    if (keys.has(id)) continue;
    let key = level;
    if (used.has(key)) for (key = 10; used.has(key); key += 1);
    used.add(key);
    keys.set(id, key);
  }
  return keys;
}

export async function resolveActivePlaygroundProtocol(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  clinicId: string,
): Promise<ActivePlaygroundProtocol | null> {
  const { data } = await supabase
    .from("protocols")
    .select("id, name, active, scale")
    .eq("clinic_id", clinicId)
    .in("name", ["vbmapp", "meus_progressos"]);

  return chooseActivePlaygroundProtocol((data ?? []) as ProtocolCandidateRow[]);
}
