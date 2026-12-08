import { getProtocolScale, type ProtocolScale } from "../protocol-assessments.ts";
import { MEUS_PROGRESSOS_AREAS } from "../protocol-templates/meus_progressos.ts";

export type PlaygroundProtocolSlug = "vbmapp" | "meus_progressos";

export type PlaygroundLevelOption = {
  value: number;
  label: string;
};

export type ActivePlaygroundProtocol = {
  id: string;
  name: PlaygroundProtocolSlug;
  displayName: string;
  scale: ProtocolScale;
  levelFieldLabel: string;
  levelOptions: PlaygroundLevelOption[];
  defaultLevel: number;
};

export const VBMAPP_PLAYGROUND_LEVELS: PlaygroundLevelOption[] = [
  { value: 1, label: "Nível 1 (0 a 18 meses)" },
  { value: 2, label: "Nível 2 (18 a 30 meses)" },
  { value: 3, label: "Nível 3 (30 a 48 meses)" },
];

export const MEUS_PROGRESSOS_PLAYGROUND_LEVELS: PlaygroundLevelOption[] = [
  { value: 0, label: "Completo (5 áreas — 200 itens)" },
  ...MEUS_PROGRESSOS_AREAS.map((area, idx) => ({ value: idx + 1, label: area })),
];

export type ProtocolCandidateRow = {
  id: string;
  name: string;
  active?: boolean | null;
  scale?: unknown;
};

/**
 * Regra de transição do Playground:
 * - Enquanto o VB-MAPP estiver ativo (`active !== false`), o Playground continua usando VB-MAPP.
 * - Quando o gestor desativar o VB-MAPP em Cadastros → Protocolos, o Playground passa
 *   automaticamente a usar "Meus Progressos" (se cadastrado e ativo).
 */
export function chooseActivePlaygroundProtocol(
  rows: readonly ProtocolCandidateRow[],
): ActivePlaygroundProtocol | null {
  const vbmapp = rows.find((r) => r.name === "vbmapp" && r.active !== false);
  if (vbmapp) {
    return {
      id: vbmapp.id,
      name: "vbmapp",
      displayName: "VB-MAPP",
      scale: getProtocolScale(vbmapp.scale),
      levelFieldLabel: "Nível do VB-MAPP",
      levelOptions: VBMAPP_PLAYGROUND_LEVELS,
      defaultLevel: 1,
    };
  }

  const meusProgressos = rows.find((r) => r.name === "meus_progressos" && r.active !== false);
  if (meusProgressos) {
    return {
      id: meusProgressos.id,
      name: "meus_progressos",
      displayName: "Meus Progressos",
      scale: getProtocolScale(meusProgressos.scale),
      levelFieldLabel: "Área do Meus Progressos",
      levelOptions: MEUS_PROGRESSOS_PLAYGROUND_LEVELS,
      defaultLevel: 0,
    };
  }

  return null;
}

export function isValidPlaygroundLevel(protocolName: PlaygroundProtocolSlug, level: number): boolean {
  if (protocolName === "vbmapp") return [1, 2, 3].includes(level);
  return Number.isInteger(level) && level >= 0 && level <= MEUS_PROGRESSOS_AREAS.length;
}

export function playgroundLevelFilter(
  protocolName: string,
  level: number,
): { kind: "all" } | { kind: "eq"; value: string } | { kind: "like"; value: string } {
  if (protocolName === "meus_progressos") {
    if (level === 0) return { kind: "all" };
    const area = MEUS_PROGRESSOS_AREAS[level - 1];
    return area ? { kind: "eq", value: area } : { kind: "all" };
  }
  return { kind: "like", value: `Nível ${level}%` };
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
