// tests/guardian-address.test.ts
// loadGuardianAddressBlock: lê só nome e vínculo do responsável e devolve o bloco de tratamento
// e saudação do prompt. Nunca lança.
import { test, mock, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb, type FakeDb } from "./helpers/bots-faq-menu-fake-db.ts";

// 12:00 UTC = 09:00 em São Paulo (sem horário de verão): saudação "Bom dia".
const NOW = "2026-11-10T12:00:00.000Z";

const state = { db: createFakeDb() as FakeDb };

mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => state.db.client } });

const { loadGuardianAddressBlock } = await import("@/lib/guardian-address");

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
  state.db = createFakeDb();
});
after(() => mock.timers.reset());

test("sem guardianId: saudação do horário, sem tratamento e sem consulta ao banco", async () => {
  const block = await loadGuardianAddressBlock(null);
  assert.match(block, /Bom dia/);
  assert.match(block, /Não use tratamento/);
  assert.equal(state.db.of("guardians", "select").length, 0);
});

test("mãe cadastrada como 'Mãe': mãezinha e primeiro nome, sem sobrenome", async () => {
  state.db.when("guardians", "select", { data: { full_name: "Maria Souza Lima", relationship: "Mãe" } });
  const block = await loadGuardianAddressBlock("g1");
  assert.match(block, /"mãezinha"/);
  assert.match(block, /Maria/);
  assert.doesNotMatch(block, /Souza|Lima/);
});

test("vínculo 'outro': chama pelo primeiro nome, sem mãezinha nem paizinho", async () => {
  state.db.when("guardians", "select", { data: { full_name: "Maria Souza Lima", relationship: "outro" } });
  const block = await loadGuardianAddressBlock("g1");
  assert.match(block, /Chame pelo primeiro nome \(Maria\)/);
  assert.doesNotMatch(block, /Trate esta pessoa por/);
});

test("erro na consulta: devolve o bloco sem tratamento e não lança", async () => {
  state.db.when("guardians", "select", { data: null, error: { message: "boom" } });
  const logged = mock.method(console, "error", () => {});
  const block = await loadGuardianAddressBlock("g1");
  assert.equal(logged.mock.callCount(), 1);
  logged.mock.restore();
  assert.match(block, /Bom dia/);
  assert.match(block, /Não use tratamento/);
});

test("a consulta pede só nome e vínculo, filtrando pelo id do responsável", async () => {
  state.db.when("guardians", "select", { data: { full_name: "Ana Paula", relationship: "pai" } });
  await loadGuardianAddressBlock("g42");
  const [call] = state.db.of("guardians", "select");
  assert.equal(call.columns, "full_name, relationship");
  assert.equal(state.db.filterValue(call, "eq", "id"), "g42");
});
