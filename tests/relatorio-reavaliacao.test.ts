// tests/relatorio-reavaliacao.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { goalStatusLabel } from "../lib/goal-status-label-pure.ts";

test("rótulo de meta cobre os 3 status reais do plano", () => {
  assert.equal(goalStatusLabel("atingida").tone, "ok");
  assert.equal(goalStatusLabel("suspensa").tone, "back");
  assert.equal(goalStatusLabel("ativa").tone, "wait");
  assert.equal(goalStatusLabel("qualquer-outro").tone, "wait");
});
