import { test } from "node:test";
import assert from "node:assert/strict";
import { pickFinancialOrFirst } from "../lib/financial-guardian.ts";

type G = { id: number; is_financial?: boolean | null; phone?: string | null };

// Oráculos: lógica original de cada cópia, copiada literalmente.
const origNullSafe = (guardians: G[] | null) => (guardians ?? []).find((g) => g.is_financial) ?? (guardians ?? [])[0];
const origNullSafeNull = (guardians: G[] | null) => (guardians ?? []).find((g) => g.is_financial) ?? (guardians ?? [])[0] ?? null;
const origNonNull = (list: G[]) => list.find((g) => g.is_financial) ?? list[0];
const origOr = (list: G[]) => list.find((g: any) => g.is_financial) || list[0];
const origAny = (guardians: any[] | null) => ((guardians as any[]) ?? []).find((g) => g.is_financial) ?? ((guardians as any[]) ?? [])[0];

const a: G = { id: 1 };
const b: G = { id: 2, is_financial: true };
const c: G = { id: 3, is_financial: false };
const d: G = { id: 4, is_financial: null };
const e: G = { id: 5, is_financial: true };
const grid: (G[] | null)[] = [
  null, [], [a], [b], [c], [d], [a, b], [b, a], [a, c, d], [c, d, a], [b, e], [e, b], [a, b, e], [d, c, e, b],
];

test("pickFinancialOrFirst igual às cópias originais em toda a grade", () => {
  for (const input of grid) {
    const got = pickFinancialOrFirst(input);
    assert.equal(got, origNullSafe(input));
    assert.equal(got ?? null, origNullSafeNull(input));
    assert.equal(got, origAny(input));
    if (input) {
      assert.equal(got, origNonNull(input));
      assert.equal(got, origOr(input));
    }
  }
});

test("undefined, vazio e múltiplos financeiros", () => {
  assert.equal(pickFinancialOrFirst(undefined), undefined);
  assert.equal(pickFinancialOrFirst([]), undefined);
  assert.equal(pickFinancialOrFirst([b, e]), b);
  assert.equal(pickFinancialOrFirst([a, c]), a);
});
