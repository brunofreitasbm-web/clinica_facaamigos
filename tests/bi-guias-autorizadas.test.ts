import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeGuias, previousMonthKey, priceFor, summarizeFaturado, toGuiaRow, type GuiaAutorizadaRow } from "../lib/bi-guias-autorizadas.ts";

const rows: GuiaAutorizadaRow[] = [
  { id: "1", insurerId: "a", insurerName: "Unimed", month: "2026-11", sessions: 20, value: 200 },
  { id: "2", insurerId: "a", insurerName: "Unimed", month: "2026-10", sessions: 10, value: 100 },
  { id: "3", insurerId: "b", insurerName: "Amil", month: "2026-11", sessions: 30, value: null },
  { id: "4", insurerId: "b", insurerName: "Amil", month: "2026-09", sessions: 5, value: 50 },
];
const now = new Date("2026-11-28T15:00:00Z");

test("total geral e comparativo mensal", () => {
  const s = summarizeGuias(rows, { scope: "total", insurerId: "all" }, now);
  assert.equal(s.guides, 4);
  assert.equal(s.sessions, 65);
  assert.equal(s.thisMonth, 2);
  assert.equal(s.prevMonth, 1);
  assert.equal(s.deltaPct, 100);
});

test("mês atual por plano", () => {
  const s = summarizeGuias(rows, { scope: "month", insurerId: "a" }, now);
  assert.equal(s.guides, 1);
  assert.equal(s.sessions, 20);
  assert.equal(s.deltaPct, 0);
});

test("sem base no mês anterior não inventa percentual", () => {
  const s = summarizeGuias(rows, { scope: "total", insurerId: "b" }, now);
  assert.equal(s.prevMonth, 0);
  assert.equal(s.deltaPct, null);
});

test("vira o ano", () => {
  assert.equal(previousMonthKey("2026-01"), "2025-12");
});

test("valor autorizado soma só guias com preço e compara com o mês anterior", () => {
  const s = summarizeGuias(rows, { scope: "total", insurerId: "all" }, now);
  assert.equal(s.value, 350);
  assert.equal(s.unpricedGuides, 1);
  assert.equal(s.valueThisMonth, 200);
  assert.equal(s.valuePrevMonth, 100);
  assert.equal(s.valueDeltaPct, 100);
  assert.equal(s.byInsurer.find((r) => r.insurerId === "b")?.value, 50);
});

test("preço vigente na data da autorização; sem preço vira null", () => {
  const prices = [{ insurerId: "a", procedureCode: "X", price: 30, validFrom: "2026-10-01", validTo: null }];
  assert.equal(priceFor(prices, "a", "X", "2026-11-05"), 30);
  assert.equal(priceFor(prices, "a", "X", "2026-09-30"), null);
  assert.equal(priceFor(prices, "a", "AVAL", "2026-11-05"), null);
  assert.equal(priceFor(prices, null, "X", "2026-11-05"), null);
  const r = toGuiaRow({ id: "1", approved_at: "2026-11-05T12:00:00Z", created_at: "2026-11-01T12:00:00Z", sessions_authorized: 4, insurerId: "a", insurerName: "A", price: 30 });
  assert.equal(r.value, 120);
});

test("faturado por competência com comparativo e filtro de plano", () => {
  const fat = [
    { insurerId: "a", month: "2026-11", amount: 300 },
    { insurerId: "a", month: "2026-10", amount: 150 },
    { insurerId: "b", month: "2026-11", amount: 100 },
  ];
  const all = summarizeFaturado(fat, { scope: "month", insurerId: "all" }, now);
  assert.equal(all.value, 400);
  assert.equal(all.valuePrevMonth, 150);
  assert.equal(all.deltaPct, 167);
  const b = summarizeFaturado(fat, { scope: "total", insurerId: "b" }, now);
  assert.equal(b.value, 100);
  assert.equal(b.deltaPct, null);
});
