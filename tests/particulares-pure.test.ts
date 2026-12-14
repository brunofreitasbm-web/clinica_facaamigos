import { test } from "node:test";
import assert from "node:assert/strict";
import { deltaLabel, percentOf, settledSummary } from "../lib/particulares-pure.ts";
import { isParticularInsurerName } from "../lib/patient-plan-pure.ts";
import { computeJourney } from "../lib/patient-journey-pure.ts";

test("comparativo e percentual dos particulares", () => {
  assert.equal(deltaLabel(112, 100), "▲ 12% vs. mês anterior");
  assert.equal(deltaLabel(50, 100), "▼ 50% vs. mês anterior");
  assert.equal(deltaLabel(5, 0), "sem base no mês anterior");
  assert.equal(percentOf(95, 190), 50);
  assert.equal(percentOf(95, 0), 0);
});

test("a linha 'Particular' de insurers não é convênio", () => {
  assert.equal(isParticularInsurerName(" particular "), true);
  assert.equal(isParticularInsurerName("IASEP"), false);
});

test("particular não espera guia: depois da avaliação vai para o PTS", () => {
  const journey = computeJourney({
    patient: { status: "interessado", evaluated_at: "2026-12-01T12:00:00Z", first_session_at: null },
    planAuthorizedByDraft: false,
    guideSent: false,
    authorizationWaived: true,
    hasActiveAuthorization: false,
    evaluations: [],
    planStatus: "nenhum",
  });
  assert.equal(journey.key, "criar_pts");
});

test("resumo de baixas compara com o pacote", () => {
  assert.equal(settledSummary(3, 5, 8), "3 de 8 sessões baixadas");
  assert.equal(settledSummary(2, 4, null), "2 de 4 sessões baixadas");
});
