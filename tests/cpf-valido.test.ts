import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidCpf } from "../lib/family-registration-pure.ts";

test("CPF do responsável: confere os dígitos antes de ir para a nota", () => {
  assert.equal(isValidCpf("12345678909"), true);
  assert.equal(isValidCpf("12345678900"), false);
  assert.equal(isValidCpf("11111111111"), false);
  assert.equal(isValidCpf("1234567890"), false);
});
