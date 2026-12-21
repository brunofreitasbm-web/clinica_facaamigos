// tests/enquetes-painel.test.ts
// Painel de enquetes do gestor: ordem, opção líder, comparativos e meses de Belém.
import { test } from "node:test";
import assert from "node:assert/strict";
import { belemMonthKey, buildPollPanel } from "../lib/enquetes-painel-pure.ts";

const polls = [
  { id: "a", body: "Qual horário?", published_at: "2026-12-30T13:00:00Z", poll_options: ["Manhã", "Tarde"], delivered: 20 },
  { id: "b", body: "Qual tema?", published_at: "2027-01-12T13:00:00Z", poll_options: ["Sono", "Escola", "Telas"], delivered: 20 },
  { id: "c", body: "Ajuda?", published_at: "2027-01-19T13:00:00Z", poll_options: ["Sim", "Não"], delivered: 10 },
];
const votes = [
  { broadcast_id: "a", option_index: 0, votes: 3 },
  { broadcast_id: "a", option_index: 1, votes: 1 },
  { broadcast_id: "b", option_index: 1, votes: 10 },
  { broadcast_id: "c", option_index: 0, votes: 2 },
  { broadcast_id: "c", option_index: 1, votes: 2 },
];

test("mais recente primeiro, com a participação da enquete anterior", () => {
  const panel = buildPollPanel(polls, votes, new Date("2027-01-20T12:00:00Z"));
  assert.deepEqual(panel.items.map((i) => i.id), ["c", "b", "a"]);
  assert.equal(panel.items[2].previousParticipationPct, null);
  assert.equal(panel.items[1].previousParticipationPct, 20);
  assert.deepEqual(panel.latest, { participationPct: 40, previousParticipationPct: 50 });
});

test("opção líder: a mais votada; empate ou sem voto não tem líder", () => {
  const panel = buildPollPanel(polls, votes, new Date("2027-01-20T12:00:00Z"));
  const byId = new Map(panel.items.map((i) => [i.id, i]));
  assert.deepEqual(byId.get("b")?.leader, { label: "Escola", pct: 100 });
  assert.equal(byId.get("c")?.leader, null);
  const empty = buildPollPanel([polls[0]], [], new Date("2027-01-20T12:00:00Z"));
  assert.equal(empty.items[0].leader, null);
});

test("mês atual contra o anterior, no fuso de Belém", () => {
  const panel = buildPollPanel(polls, votes, new Date("2027-01-20T12:00:00Z"));
  assert.deepEqual(panel.month, { polls: 2, votes: 14 });
  assert.deepEqual(panel.previousMonth, { polls: 1, votes: 4 });
  // 01/01 às 01h UTC ainda é 31/12 em Belém.
  assert.equal(belemMonthKey("2027-01-01T01:00:00Z"), "2026-12");
});

test("sem enquetes publicadas o painel vem vazio", () => {
  const panel = buildPollPanel([], [], new Date());
  assert.equal(panel.items.length, 0);
  assert.equal(panel.latest, null);
});
