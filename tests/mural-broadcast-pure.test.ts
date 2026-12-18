// tests/mural-broadcast-pure.test.ts
// Regras puras da programação do mural: texto do post, nome no e-mail,
// e-mail de aviso e a próxima terça às 10h (Belém, UTC-3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBroadcastEmail, firstName, nextTuesdayAt10, renderFeedBody } from "../lib/mural-broadcast-pure.ts";

test("renderFeedBody troca {{responsavel}} por família", () => {
  assert.equal(renderFeedBody("Oi, {{responsavel}}!"), "Oi, família!");
  assert.equal(renderFeedBody("{{responsavel}}, olhe. {{responsavel}}!"), "família, olhe. família!");
});

test("renderFeedBody não mexe em texto sem variável", () => {
  assert.equal(renderFeedBody("Sem variável aqui."), "Sem variável aqui.");
});

test("firstName devolve o primeiro nome com inicial maiúscula", () => {
  assert.equal(firstName("maria da silva"), "Maria");
  assert.equal(firstName("  JOÃO  Pedro"), "João");
});

test("firstName cai em família quando não há nome", () => {
  assert.equal(firstName("   "), "família");
  assert.equal(firstName(null), "família");
  assert.equal(firstName(undefined), "família");
});

test("buildBroadcastEmail: assunto fixo, nome, link e sem variável solta", () => {
  const email = buildBroadcastEmail({ guardianName: "Ana Souza", portalUrl: "https://x.test/familia" });
  assert.equal(email.subject, "Tem novidade no mural da família");
  assert.match(email.html, /Ana/);
  assert.match(email.html, /href="https:\/\/x\.test\/familia"/);
  assert.match(email.html, /Abrir o mural/);
  assert.ok(!email.html.includes("{{"));
  assert.match(email.text, /https:\/\/x\.test\/familia/);
});

test("buildBroadcastEmail escapa HTML no nome", () => {
  const email = buildBroadcastEmail({ guardianName: "<b>Ana</b>", portalUrl: "https://x.test/familia" });
  assert.ok(!email.html.includes("<b>Ana</b>"));
});

test("nextTuesdayAt10: de uma sexta vai para a terça seguinte às 10h", () => {
  const next = nextTuesdayAt10(new Date("2026-12-18T12:00:00-03:00"));
  assert.equal(next.toISOString(), new Date("2026-12-22T10:00:00-03:00").toISOString());
});

test("nextTuesdayAt10: terça antes das 10h devolve o mesmo dia", () => {
  const next = nextTuesdayAt10(new Date("2026-12-22T09:00:00-03:00"));
  assert.equal(next.toISOString(), new Date("2026-12-22T10:00:00-03:00").toISOString());
});

test("nextTuesdayAt10: terça às 10h em ponto ou depois vai para a semana seguinte", () => {
  assert.equal(
    nextTuesdayAt10(new Date("2026-12-22T10:00:00-03:00")).toISOString(),
    new Date("2026-12-29T10:00:00-03:00").toISOString(),
  );
  assert.equal(
    nextTuesdayAt10(new Date("2026-12-22T10:01:00-03:00")).toISOString(),
    new Date("2026-12-29T10:00:00-03:00").toISOString(),
  );
});

test("nextTuesdayAt10: segunda à noite no fuso de Belém ainda é segunda", () => {
  // 23h de segunda em Belém já é terça em UTC; a terça de Belém é o dia seguinte.
  const next = nextTuesdayAt10(new Date("2026-12-21T23:30:00-03:00"));
  assert.equal(next.toISOString(), new Date("2026-12-22T10:00:00-03:00").toISOString());
});
