// tests/contract-semester-pure.test.ts
//
// Contrato particular semestral: fim = início + 6 meses − 1 dia, alerta de renovação,
// e nada é gravado para contratos antigos (o fim é só previsto).
import { test } from "node:test";
import assert from "node:assert/strict";
import { semesterEnd, semesterInfo, semesterLabel } from "../lib/contract-semester-pure.ts";

test("fim do semestre: 6 meses menos 1 dia", () => {
  assert.equal(semesterEnd("2026-01-15"), "2026-07-14");
  assert.equal(semesterEnd("2026-07-01"), "2026-12-31");
  assert.equal(semesterEnd("2026-12-17"), "2027-06-16");
});

test("início no dia 31 cai no fim do mês mais curto", () => {
  assert.equal(semesterEnd("2026-08-31"), "2027-02-27");
  assert.equal(semesterEnd("2026-01-31"), "2026-07-30");
});

test("data inválida não gera semestre", () => {
  assert.equal(semesterEnd("17/12/2026"), null);
  assert.equal(semesterInfo("lixo", null, "2026-12-17"), null);
});

test("alerta: vigente, vence em até 30 dias, vencido", () => {
  assert.equal(semesterInfo("2026-12-01", null, "2026-12-17")?.state, "vigente");
  const soon = semesterInfo("2026-07-01", "2026-12-31", "2026-12-17");
  assert.equal(soon?.state, "vence_em_breve");
  assert.equal(soon?.daysLeft, 14);
  assert.equal(semesterLabel(soon!), "Semestre vence em 14 dias: renovar");
  const late = semesterInfo("2026-01-01", "2026-06-30", "2026-07-02");
  assert.equal(late?.state, "vencido");
  assert.equal(semesterLabel(late!), "Semestre venceu há 2 dias: renovar");
});

test("contrato antigo sem data de fim usa o previsto, sem alterar a vigência", () => {
  const info = semesterInfo("2026-03-10", null, "2026-12-17");
  assert.equal(info?.predicted, true);
  assert.equal(info?.end, "2026-09-09");
  assert.equal(semesterInfo("2026-03-10", "2026-09-09", "2026-12-17")?.predicted, false);
});
