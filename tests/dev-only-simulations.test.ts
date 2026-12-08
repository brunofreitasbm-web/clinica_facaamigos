// tests/dev-only-simulations.test.ts
//
// Horários simulados, paciente fictício e documento demo não podem existir em produção.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { isDevEnvironment } from "../lib/dev-only.ts";

test("isDevEnvironment: falso em produção, verdadeiro nos demais", () => {
  assert.equal(isDevEnvironment({ NODE_ENV: "production" }), false);
  assert.equal(isDevEnvironment({ NODE_ENV: "development" }), true);
  assert.equal(isDevEnvironment({ NODE_ENV: "test" }), true);
  assert.equal(isDevEnvironment({}), true);
});

test("paciente fictício do WhatsApp não existe mais no código", () => {
  // o arquivo que o criava foi removido
  assert.equal(existsSync("app/actions/anamnesis-chatbot.ts"), false);
});
