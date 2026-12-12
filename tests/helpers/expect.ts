// Mini `expect` para os testes do node:test (a v1 não usa vitest). Só o que os testes do Incentivo precisam.
import assert from "node:assert/strict";

function contem(real: unknown, parte: unknown): boolean {
  if (parte === null || typeof parte !== "object") return Object.is(real, parte);
  if (real === null || typeof real !== "object") return false;
  return Object.entries(parte as Record<string, unknown>).every(([k, v]) => contem((real as Record<string, unknown>)[k], v));
}

export function expect(real: unknown) {
  return {
    toBe: (esperado: unknown) => assert.ok(Object.is(real, esperado), `esperava ${String(esperado)}, veio ${String(real)}`),
    toEqual: (esperado: unknown) => assert.deepStrictEqual(real, esperado),
    toBeNull: () => assert.equal(real, null),
    toHaveLength: (n: number) => assert.equal((real as { length: number }).length, n),
    toBeGreaterThan: (n: number) => assert.ok((real as number) > n),
    toMatchObject: (parte: unknown) => assert.ok(contem(real, parte), `não contém ${JSON.stringify(parte)}: ${JSON.stringify(real)}`),
    toThrow: () => assert.throws(real as () => unknown),
  };
}
