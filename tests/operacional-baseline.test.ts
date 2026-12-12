process.env.TZ = "UTC";

import { test } from "node:test";
import assert from "node:assert/strict";
import { elapsedWindowOfPreviousMonth, businessDaysInWindow, occupancyPct } from "@/app/gestor/inteligencia/operacional/baseline";

test("janela comparável: mesmos dias corridos do mês anterior", () => {
  const w = elapsedWindowOfPreviousMonth(new Date("2026-11-18T15:00:00Z"));
  assert.equal(w.startISO, "2026-10-01T00:00:00.000Z");
  assert.equal(w.endISO, "2026-10-19T00:00:00.000Z");
  assert.equal(w.days, 18);
});

test("dia 31 num mês anterior mais curto é limitado ao último dia", () => {
  const w = elapsedWindowOfPreviousMonth(new Date("2026-12-31T10:00:00Z"));
  assert.equal(w.startISO, "2026-11-01T00:00:00.000Z");
  assert.equal(w.endISO, "2026-12-01T00:00:00.000Z");
  assert.equal(w.days, 30);
});

test("virada de ano", () => {
  const w = elapsedWindowOfPreviousMonth(new Date("2027-01-05T10:00:00Z"));
  assert.equal(w.startISO, "2026-12-01T00:00:00.000Z");
  assert.equal(w.days, 5);
});

test("dias úteis (seg a sex) dentro da janela", () => {
  // 1º a 18/out/2026 (quinta a domingo): 1, 2, 5 a 9 e 12 a 16 = 12 (feriado não é descontado, só fim de semana)
  assert.equal(businessDaysInWindow("2026-10-01T00:00:00.000Z", 18), 12);
});

test("ocupação = horas / (salas × dias úteis × 8h), teto 100%, nulo sem capacidade", () => {
  assert.equal(occupancyPct(40, 2, 10), 25);
  assert.equal(occupancyPct(500, 2, 10), 100);
  assert.equal(occupancyPct(10, 0, 10), null);
  assert.equal(occupancyPct(10, 2, 0), null);
});
