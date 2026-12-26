// Decide o que a pílula de convênio mostra para um paciente a partir das linhas de
// `patient_insurance`. PURO (sem alias `@/`) para rodar em node --test.
//
// Três estados:
//  - "plan": existe convênio identificado (insurer_id preenchido, não particular);
//  - "particular": o operador marcou "é particular" (is_private = true);
//  - "unknown": sem linha ou só linha sem convênio identificável. Aqui a tela
//    oferece a caixinha "É particular" em vez de assumir Particular sozinha.
// Convênio identificado ganha de Particular: não depende da ordem das linhas.

export type InsuranceRowForPlan = {
  is_private?: boolean | null;
  plan_name?: string | null;
  insurers?:
    | { name?: string | null; badge_color?: string | null }
    | { name?: string | null; badge_color?: string | null }[]
    | null;
};

type PlanPill =
  | { kind: "plan"; name: string; color: string | null }
  | { kind: "particular"; name: "Particular"; color: string }
  | { kind: "unknown"; name: null; color: null };

// ui-exempt: cor de identificação do convênio (dado de domínio; o badge usa hex para compor transparência)
const PARTICULAR_COLOR = "#64748b";

function insurerOf(row: InsuranceRowForPlan) {
  return Array.isArray(row.insurers) ? (row.insurers[0] ?? null) : (row.insurers ?? null);
}

export function resolvePlanPill(rows: InsuranceRowForPlan[] | null | undefined): PlanPill {
  const list = rows ?? [];
  for (const row of list) {
    const insurer = insurerOf(row);
    if (!row.is_private && insurer?.name?.trim()) {
      return { kind: "plan", name: insurer.name.trim(), color: insurer.badge_color ?? null };
    }
  }
  if (list.some((r) => r.is_private)) {
    return { kind: "particular", name: "Particular", color: PARTICULAR_COLOR };
  }
  return { kind: "unknown", name: null, color: null };
}

/**
 * Plano em texto para o Chat (lista e resumo do caso): mesma decisão da pílula, mais o nome do
 * produto (`plan_name`). Sem convênio nem Particular, vale o `plan_name` digitado; senão, `null`.
 */
export function resolvePlanLabel(
  rows: InsuranceRowForPlan[] | null | undefined,
): { name: string; color: string | null; planName: string | null } | null {
  const list = rows ?? [];
  const pill = resolvePlanPill(list);
  if (pill.kind === "plan") {
    const row = list.find((r) => !r.is_private && insurerOf(r)?.name?.trim() === pill.name);
    return { name: pill.name, color: pill.color, planName: row?.plan_name?.trim() || null };
  }
  if (pill.kind === "particular") return { name: pill.name, color: pill.color, planName: null };
  const typed = list.map((r) => r.plan_name?.trim()).find(Boolean);
  return typed ? { name: typed, color: null, planName: null } : null;
}

/** Existe uma linha "Particular" em `insurers` (tabela de preços): nunca é opção de convênio. */
export function isParticularInsurerName(name: string | null | undefined): boolean {
  return (name ?? "").trim().toLowerCase() === "particular";
}
