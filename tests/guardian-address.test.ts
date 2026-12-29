// tests/guardian-address.test.ts
// loadGuardianAddressBlock: lê os responsáveis que usam o mesmo telefone e devolve o bloco de
// tratamento e saudação do prompt. Vínculos diferentes no mesmo número => sem tratamento por
// vínculo (não chuta). Nunca lança.
import { test, mock, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb, type FakeDb } from "./helpers/bots-faq-menu-fake-db.ts";

// 12:00 UTC = 09:00 em São Paulo (sem horário de verão): saudação "Bom dia".
const NOW = "2026-11-10T12:00:00.000Z";
const PHONE = "+5591988887777";

const state = { db: createFakeDb() as FakeDb };

mock.module("@/lib/supabase/admin", { namedExports: { createAdminClient: () => state.db.client } });

const { loadGuardianAddressBlock } = await import("@/lib/guardian-address");

const row = (id: string, full_name: string, relationship: string | null, phone: string) => ({ id, full_name, relationship, phone });

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
  state.db = createFakeDb();
});
after(() => mock.timers.reset());

test("sem guardianId: saudação do horário, sem tratamento e sem consulta ao banco", async () => {
  const block = await loadGuardianAddressBlock(null, PHONE);
  assert.match(block, /Bom dia/);
  assert.match(block, /Não use tratamento/);
  assert.equal(state.db.of("guardians", "select").length, 0);
});

test("mãe cadastrada como 'Mãe': senhora e primeiro nome, sem sobrenome", async () => {
  state.db.when("guardians", "select", { data: [row("g1", "Maria Souza Lima", "Mãe", "91988887777")] });
  const block = await loadGuardianAddressBlock("g1", PHONE);
  assert.match(block, /Trate esta pessoa por "senhora"/);
  assert.match(block, /Maria/);
  assert.doesNotMatch(block, /Souza|Lima/);
});

test("vínculo 'outro': chama pelo primeiro nome, sem senhora nem senhor", async () => {
  state.db.when("guardians", "select", { data: [row("g1", "Maria Souza Lima", "outro", "91988887777")] });
  const block = await loadGuardianAddressBlock("g1", PHONE);
  assert.match(block, /Chame pelo primeiro nome \(Maria\)/);
  assert.doesNotMatch(block, /Trate esta pessoa por/);
});

test("mãe e pai no mesmo telefone: não chuta o vínculo, chama pelo primeiro nome", async () => {
  state.db.when("guardians", "select", {
    data: [row("g1", "Maria Souza", "mae", "91988887777"), row("g2", "João Souza", "pai", "+5591988887777")],
  });
  const block = await loadGuardianAddressBlock("g1", PHONE);
  assert.match(block, /Chame pelo primeiro nome \(Maria\)/);
  assert.doesNotMatch(block, /Trate esta pessoa por/);
});

test("dois responsáveis com o mesmo vínculo no número mantêm o tratamento", async () => {
  state.db.when("guardians", "select", {
    data: [row("g1", "Maria Souza", "mae", "91988887777"), row("g2", "Ana Souza", "Mãe", "91988887777")],
  });
  assert.match(await loadGuardianAddressBlock("g1", PHONE), /Trate esta pessoa por "senhora"/);
});

test("pai de outro DDD que só coincide nos últimos dígitos não conta como o mesmo telefone", async () => {
  state.db.when("guardians", "select", {
    data: [row("g1", "Maria Souza", "mae", "91988887777"), row("g2", "João Lima", "pai", "81988887777")],
  });
  assert.match(await loadGuardianAddressBlock("g1", PHONE), /Trate esta pessoa por "senhora"/);
});

test("responsável do guardianId ausente da consulta: sem tratamento", async () => {
  state.db.when("guardians", "select", { data: [row("g9", "Outra Pessoa", "mae", "91988887777")] });
  const block = await loadGuardianAddressBlock("g1", PHONE);
  assert.match(block, /Não use tratamento/);
  assert.doesNotMatch(block, /Outra/);
});

test("erro na consulta: devolve o bloco sem tratamento e não lança", async () => {
  state.db.when("guardians", "select", { data: null, error: { message: "boom" } });
  const logged = mock.method(console, "error", () => {});
  const block = await loadGuardianAddressBlock("g1", PHONE);
  assert.equal(logged.mock.callCount(), 1);
  logged.mock.restore();
  assert.match(block, /Bom dia/);
  assert.match(block, /Não use tratamento/);
});

test("uma única consulta, só com as colunas necessárias, filtrando pelo final do telefone", async () => {
  state.db.when("guardians", "select", { data: [row("g1", "Ana Paula", "pai", "91988887777")] });
  await loadGuardianAddressBlock("g1", PHONE);
  const calls = state.db.of("guardians", "select");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].columns, "id, full_name, relationship, phone");
  assert.equal(state.db.filterValue(calls[0], "ilike", "phone"), "%88887777");
});
