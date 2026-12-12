// lib/plan-choice-pure.ts
// Escolha de plano no cadastro "Novo paciente": convênio (id), Particular ou A definir.
// PURO: sem I/O e sem imports com alias `@/` (testado em tests/plan-choice-pure.test.ts).

export const PLAN_CHOICE_PARTICULAR = "particular";
export const PLAN_CHOICE_UNDEFINED = "a_definir";

export type PlanChoice = { kind: "insurer"; insurerId: string } | { kind: "particular" } | { kind: "undefined" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Valor do select -> escolha. Ausente vale "a definir" (chamadores antigos, como o Chat).
 * Valor desconhecido devolve null: o cadastro recusa em vez de gravar plano errado.
 */
export function parsePlanChoice(value: string | undefined | null): PlanChoice | null {
  const v = (value ?? "").trim();
  if (v === "" || v === PLAN_CHOICE_UNDEFINED) return { kind: "undefined" };
  if (v === PLAN_CHOICE_PARTICULAR) return { kind: "particular" };
  if (UUID.test(v)) return { kind: "insurer", insurerId: v };
  return null;
}
