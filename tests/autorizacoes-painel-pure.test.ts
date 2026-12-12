import { test } from "node:test";
import assert from "node:assert/strict";
import { buildKpis, monthLabel, mostDenied, previousMonth } from "../lib/autorizacoes/painel-pure.ts";

test("previousMonth e monthLabel", () => {
  assert.equal(previousMonth("2026-01-01"), "2025-12-01");
  assert.equal(previousMonth("2026-12-01"), "2026-11-01");
  assert.equal(monthLabel("2026-11-01"), "nov/26");
});

test("buildKpis: cada indicador vem com o comparativo do mês anterior", () => {
  const rows = [
    { mes: "2026-11-01", enviadas: 10, respondidas: 10, autorizadas: 6, parciais: 2, negadas: 2, sem_resposta: 0, dias_ate_resposta: 4 },
    { mes: "2026-12-01", enviadas: 12, respondidas: 10, autorizadas: 8, parciais: 1, negadas: 1, sem_resposta: 2, dias_ate_resposta: 3 },
  ];
  const k = Object.fromEntries(buildKpis(rows, "2026-12-01").map((x) => [x.key, x]));
  assert.equal(k.enviadas.value, "12");
  assert.equal(k.enviadas.comparison, "▲ 2 vs nov/26");
  assert.equal(k.integral.value, "80%");
  assert.equal(k.integral.comparison, "▲ 20 p.p. vs nov/26");
  assert.equal(k.integral.tone, "bom");
  assert.equal(k.negada.comparison, "▼ 10 p.p. vs nov/26");
  assert.equal(k.negada.tone, "bom");
  assert.equal(k.dias.comparison, "▼ 1 dias vs nov/26");
  const sem = Object.fromEntries(buildKpis(rows.slice(1), "2026-12-01").map((x) => [x.key, x]));
  assert.equal(sem.integral.comparison, "sem dado em nov/26 para comparar");
});

test("mostDenied: terapias mais negadas do mês, com o mês anterior ao lado", () => {
  const items = [
    { mes: "2026-12-01", codigo: "80040065", descricao: "TO C/ INTEGRAÇÃO SENSORIAL", pedidas: 4, negadas: 3 },
    { mes: "2026-12-01", codigo: "80040061", descricao: "ABA", pedidas: 2, negadas: 1 },
    { mes: "2026-12-01", codigo: "80040055", descricao: "TO", pedidas: 5, negadas: 0 },
    { mes: "2026-11-01", codigo: "80040065", descricao: "TO C/ INTEGRAÇÃO SENSORIAL", pedidas: 2, negadas: 1 },
  ];
  const top = mostDenied(items, "2026-12-01");
  assert.deepEqual(top.map((t) => [t.codigo, t.taxa, t.antes]), [
    ["80040065", 75, "1 de 2 em nov/26"],
    ["80040061", 50, "nenhuma em nov/26"],
  ]);
});
