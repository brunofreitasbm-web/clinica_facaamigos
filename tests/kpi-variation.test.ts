import { test } from "node:test";
import assert from "node:assert/strict";
import { computeVariation, NO_BASE_TEXT } from "../lib/kpi-variation.ts";

test("alta percentual: seta, % e referência na mesma linha", () => {
  const v = computeVariation(112, 100, { reference: "mês anterior" });
  assert.equal(v.hasBase, true);
  assert.equal(v.trend, "up");
  assert.equal(v.pct, 12);
  assert.equal(v.tone, "positive");
  assert.equal(v.text, "▲ 12% vs. mês anterior");
});

test("queda percentual: seta para baixo e tom negativo", () => {
  const v = computeVariation(75, 100);
  assert.equal(v.trend, "down");
  assert.equal(v.pct, -25);
  assert.equal(v.tone, "negative");
  assert.equal(v.text, "▼ 25% vs. período anterior");
});

test("menor é melhor inverte o tom, não a seta", () => {
  const v = computeVariation(5, 10, { higherIsBetter: false, reference: "mês anterior" });
  assert.equal(v.trend, "down");
  assert.equal(v.tone, "positive");
  assert.equal(v.text, "▼ 50% vs. mês anterior");
});

test("higherIsBetter null mantém tom neutro", () => {
  const v = computeVariation(20, 10, { higherIsBetter: null });
  assert.equal(v.trend, "up");
  assert.equal(v.tone, "neutral");
});

test("sem variação", () => {
  const v = computeVariation(10, 10, { reference: "mês anterior" });
  assert.equal(v.trend, "flat");
  assert.equal(v.tone, "neutral");
  assert.equal(v.text, "= sem variação vs. mês anterior");
});

test("base zero não divide: sem base de comparação", () => {
  const v = computeVariation(10, 0);
  assert.equal(v.hasBase, false);
  assert.equal(v.trend, "none");
  assert.equal(v.pct, null);
  assert.equal(v.text, NO_BASE_TEXT);
  assert.equal(NO_BASE_TEXT, "sem base de comparação");
});

test("base ausente, atual ausente ou não numérico: sem base de comparação", () => {
  for (const [c, p] of [[10, null], [10, undefined], [null, 10], [undefined, 10], [Number.NaN, 10], [10, Number.NaN], [Infinity, 10]] as const) {
    const v = computeVariation(c, p);
    assert.equal(v.hasBase, false, `${c}/${p}`);
    assert.equal(v.text, NO_BASE_TEXT);
    assert.equal(v.tone, "neutral");
  }
});

test("atual zero com base positiva é queda de 100%", () => {
  const v = computeVariation(0, 8);
  assert.equal(v.pct, -100);
  assert.equal(v.text, "▼ 100% vs. período anterior");
});

test("base negativa usa o módulo (resultado líquido de prejuízo para menos prejuízo é alta)", () => {
  const v = computeVariation(-50, -100);
  assert.equal(v.trend, "up");
  assert.equal(v.pct, 50);
});

test("arredonda para 1 casa só quando precisa", () => {
  assert.equal(computeVariation(1005, 1000).pct, 0.5);
  assert.equal(computeVariation(1000.2, 1000).trend, "flat");
  assert.equal(computeVariation(133, 100).pct, 33);
});

test("modo absoluto (pontos, minutos): aceita base zero e mostra a diferença", () => {
  const v = computeVariation(45, 40, { mode: "abs", unit: " p.p.", reference: "período anterior" });
  assert.equal(v.delta, 5);
  assert.equal(v.text, "▲ 5 p.p. vs. período anterior");
  const z = computeVariation(3, 0, { mode: "abs", unit: " h" });
  assert.equal(z.hasBase, true);
  assert.equal(z.text, "▲ 3 h vs. período anterior");
  assert.equal(computeVariation(3, null, { mode: "abs" }).text, NO_BASE_TEXT);
});

test("texto para leitor de tela não depende de seta nem de cor", () => {
  assert.equal(computeVariation(112, 100, { reference: "mês anterior" }).srText, "alta de 12% em relação ao mês anterior");
  assert.equal(computeVariation(75, 100).srText, "queda de 25% em relação ao período anterior");
  assert.equal(computeVariation(10, 10).srText, "sem variação em relação ao período anterior");
  assert.equal(computeVariation(10, 0).srText, "sem base de comparação");
});
