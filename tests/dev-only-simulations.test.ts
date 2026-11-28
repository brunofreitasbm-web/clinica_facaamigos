// tests/dev-only-simulations.test.ts
//
// Horários simulados, paciente fictício e documento demo não podem existir em produção.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDevEnvironment } from "../lib/dev-only.ts";

test("isDevEnvironment: falso em produção, verdadeiro nos demais", () => {
  assert.equal(isDevEnvironment({ NODE_ENV: "production" }), false);
  assert.equal(isDevEnvironment({ NODE_ENV: "development" }), true);
  assert.equal(isDevEnvironment({ NODE_ENV: "test" }), true);
  assert.equal(isDevEnvironment({}), true);
});

const chatbot = readFileSync("app/actions/anamnesis-chatbot.ts", "utf8");

test("horários simulados: sem IDs fictícios e desligados em produção", () => {
  assert.doesNotMatch(chatbot, /p0000000-0000-0000-0000-000000000002/);
  assert.doesNotMatch(chatbot, /r0000000-0000-0000-0000-000000000001/);
  const fn = chatbot.slice(chatbot.indexOf("async function generateAvailableSlotsForSupervisor"));
  assert.ok(fn.indexOf("isDevEnvironment()") < fn.indexOf("createAdminClient()"));
});

test("aprovação sem horários reais não deixa o bot esperando uma escolha impossível", () => {
  const fn = chatbot.slice(chatbot.indexOf("export async function approveAnamnesisDocumentAction"));
  const noSlots = fn.indexOf("slots.length === 0");
  assert.ok(noSlots > 0);
  assert.ok(noSlots < fn.indexOf('current_step: "awaiting_slot_selection"'));
});

test("paciente fictício do WhatsApp só em desenvolvimento", () => {
  const fn = chatbot.slice(chatbot.indexOf("export async function createMockWhatsAppAnamnesisRequestAction"));
  assert.ok(fn.indexOf("isDevEnvironment()") < fn.indexOf("createAdminClient()"));
});
