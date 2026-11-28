import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeGuias, previousMonthKey, type GuiaAutorizadaRow } from "../lib/bi-guias-autorizadas.ts";

const rows: GuiaAutorizadaRow[] = [
  { id: "1", insurerId: "a", insurerName: "Unimed", month: "2026-11", sessions: 20 },
  { id: "2", insurerId: "a", insurerName: "Unimed", month: "2026-10", sessions: 10 },
  { id: "3", insurerId: "b", insurerName: "Amil", month: "2026-11", sessions: 30 },
  { id: "4", insurerId: "b", insurerName: "Amil", month: "2026-09", sessions: 5 },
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
