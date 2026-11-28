// tests/reagendamentos-fila.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const actions = readFileSync("app/supervisao/reagendamentos/actions.ts", "utf8");

test("recusar cancela com motivo e responsável; nunca apaga o agendamento", () => {
  assert.ok(!/\.delete\(\)/.test(actions));
  assert.match(actions, /status: "cancelada_clinica"/);
  assert.match(actions, /cancel_reason: REJECTION_REASON/);
  assert.match(actions, /cancelled_by: ctx\.user\.id/);
});

test("a decisão só vale para horário ainda pendente (evita decidir duas vezes)", () => {
  assert.equal((actions.match(/\.eq\("status", PENDING_STATUS\)/g) ?? []).length, 2);
});
