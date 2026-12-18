// tests/mural-poll-pure.test.ts
// Regras puras da enquete de um toque: validação das opções, placar com
// participação e o comparativo com a enquete anterior (regra 1 do projeto).
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePollOptions, participationComparison, pollSummary } from "../lib/mural-poll-pure.ts";

test("normalizePollOptions: tira espaços e linhas vazias", () => {
  const r = normalizePollOptions(["  Sábado ", "", "Online", "   "]);
  assert.deepEqual(r, { ok: true, options: ["Sábado", "Online"] });
});

test("normalizePollOptions: exige de 2 a 4 opções", () => {
  assert.equal(normalizePollOptions(["Só uma"]).ok, false);
  assert.equal(normalizePollOptions(["a", "b", "c", "d", "e"]).ok, false);
  assert.equal(normalizePollOptions(["a", "b", "c", "d"]).ok, true);
});

test("normalizePollOptions: recusa repetida (sem diferenciar maiúscula) e opção longa", () => {
  const dup = normalizePollOptions(["Online", "online"]);
  assert.equal(dup.ok, false);
  const long = normalizePollOptions(["a".repeat(61), "b"]);
  assert.equal(long.ok, false);
});

test("pollSummary: votos e percentual por opção, participação sobre as famílias que receberam", () => {
  const s = pollSummary(["A", "B", "C"], [{ option_index: 0, votes: 3 }, { option_index: 2, votes: 1 }], 10);
  assert.deepEqual(s.rows, [
    { label: "A", votes: 3, pct: 75 },
    { label: "B", votes: 0, pct: 0 },
    { label: "C", votes: 1, pct: 25 },
  ]);
  assert.equal(s.total, 4);
  assert.equal(s.participationPct, 40);
});

test("pollSummary: sem votos e sem famílias não divide por zero", () => {
  const s = pollSummary(["A", "B"], [], 0);
  assert.equal(s.total, 0);
  assert.equal(s.participationPct, 0);
  assert.deepEqual(s.rows.map((r) => r.pct), [0, 0]);
});

test("participationComparison: sobe, desce, igual e primeira enquete", () => {
  assert.equal(participationComparison(40, 32), "▲ 8 pontos vs. enquete anterior");
  assert.equal(participationComparison(20, 25), "▼ 5 pontos vs. enquete anterior");
  assert.equal(participationComparison(30, 30), "= igual à enquete anterior");
  assert.equal(participationComparison(30, null), "Primeira enquete, sem comparação ainda");
  assert.equal(participationComparison(31, 30), "▲ 1 ponto vs. enquete anterior");
});
