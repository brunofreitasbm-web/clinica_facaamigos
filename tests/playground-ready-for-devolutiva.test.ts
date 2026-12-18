// tests/playground-ready-for-devolutiva.test.ts
//
// Balão do avaliador: crianças com 5 avaliações no Playground e sem OK.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canSeeReadyDevolutivaBalloon, pickReadyForDevolutiva, readyBannerTitle } from "../lib/playground/ready-for-devolutiva-pure.ts";

const row = (o: Partial<Parameters<typeof pickReadyForDevolutiva>[0][number]> & { patientId: string }) => ({
  patientName: "Maria",
  visitsDone: 5,
  okGiven: false,
  ...o,
});

test("só entra com 5 avaliações e sem OK", () => {
  const out = pickReadyForDevolutiva([
    row({ patientId: "a", patientName: "Ana" }),
    row({ patientId: "b", visitsDone: 4 }),
    row({ patientId: "c", okGiven: true }),
  ]);
  assert.deepEqual(out.map((c) => c.patientId), ["a"]);
});

test("criança com duas séries aparece uma vez; lista em ordem alfabética", () => {
  const out = pickReadyForDevolutiva([
    row({ patientId: "z", patientName: "Zeca" }),
    row({ patientId: "a", patientName: "Ana" }),
    row({ patientId: "a", patientName: "Ana" }),
  ]);
  assert.deepEqual(out.map((c) => c.patientName), ["Ana", "Zeca"]);
});

test("título no singular e no plural", () => {
  assert.equal(readyBannerTitle(1), "1 criança completou 5 avaliações no Playground");
  assert.equal(readyBannerTitle(5), "5 crianças completaram 5 avaliações no Playground");
});

test("balão: terapeuta avaliador, supervisão e gestor veem; terapeuta comum e demais papéis não", () => {
  assert.equal(canSeeReadyDevolutivaBalloon("terapeuta", true), true);
  assert.equal(canSeeReadyDevolutivaBalloon("gestor", false), true);
  assert.equal(canSeeReadyDevolutivaBalloon("terapeuta", false), false);
  assert.equal(canSeeReadyDevolutivaBalloon("supervisor", false), true);
  assert.equal(canSeeReadyDevolutivaBalloon("recepcao", false), false);
  assert.equal(canSeeReadyDevolutivaBalloon(null, false), false);
});

test("consulta do balão conta entradas no banco e não lê linha a linha (a API corta em 1000)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../lib/playground/ready-for-devolutiva.ts", import.meta.url), "utf8");
  assert.match(src, /playground_entries\(count\)/);
  assert.doesNotMatch(src, /from\("playground_entries"\)/);
});

test("OK em lote avisa quando não havia ninguém pendente, em vez de dar sucesso", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/ready-devolutiva-balloon.tsx", import.meta.url), "utf8");
  assert.match(src, /res\.total === 0/);
});
