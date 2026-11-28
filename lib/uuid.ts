// lib/uuid.ts — validação de UUID sem dependências (usável em client, server e testes).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Igual a `isUuid` para strings, mas devolve boolean puro (sem estreitar o tipo no ramo falso). */
export function isUuidFormat(value: string): boolean {
  return UUID_RE.test(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}
