import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRowFitsAvailability, describeAvailability, normalizeAvailability } from "../lib/devolutiva-availability-pure.ts";

test("normaliza: ordena e remove repetidos", () => {
  const r = normalizeAvailability(["SEX", "SEG", "SEG"], ["TARDE", "MANHA"]);
  assert.deepEqual(r, { ok: true, value: { days: ["SEG", "SEX"], shifts: ["MANHA", "TARDE"] } });
});

test("exige ao menos um dia e um turno, com mensagem de ação", () => {
  const semDia = normalizeAvailability([], ["MANHA"]);
  const semTurno = normalizeAvailability(["SEG"], []);
  assert.equal(semDia.ok, false);
  assert.equal(semTurno.ok, false);
  if (!semDia.ok) assert.match(semDia.error, /ao menos um dia/);
  if (!semTurno.ok) assert.match(semTurno.error, /ao menos um turno/);
});

test("rejeita valores fora da lista", () => {
  assert.equal(normalizeAvailability(["DOM"], ["MANHA"]).ok, false);
  assert.equal(normalizeAvailability(["SEG"], ["MADRUGADA"]).ok, false);
  assert.equal(normalizeAvailability("SEG", "MANHA").ok, false);
});

test("descreve em português simples", () => {
  assert.equal(describeAvailability({ days: ["SEG", "QUA", "SEX"], shifts: ["MANHA", "TARDE"] }), "Seg, Qua e Sex · Manhã e Tarde");
  assert.equal(describeAvailability({ days: ["SAB"], shifts: ["NOITE"] }), "Sáb · Noite");
});

test("linha do PTS tem que caber na disponibilidade travada", () => {
  const a = { days: ["SEG", "QUA"], shifts: ["MANHA"] } as const;
  const av = { days: [...a.days], shifts: [...a.shifts] };
  assert.equal(checkRowFitsAvailability({ dias: ["SEG"], turno: "MANHA" }, av), null);
  assert.match(checkRowFitsAvailability({ dias: ["TER"], turno: "MANHA" }, av) ?? "", /Ter/);
  assert.match(checkRowFitsAvailability({ dias: ["SEG"], turno: "TARDE" }, av) ?? "", /Tarde/);
});
