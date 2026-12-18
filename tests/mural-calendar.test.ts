// tests/mural-calendar.test.ts
// Calendário sugerido do mural: 12 publicações, uma por semana, com as travas
// de marca e de regulação aplicadas ao texto público.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SUGGESTED_BROADCASTS, SUGGESTED_POLLS, scheduleSuggestedBroadcasts } from "../lib/mural-calendar.ts";

test("são 12 publicações, semanas de 1 a 12 sem repetição", () => {
  assert.equal(SUGGESTED_BROADCASTS.length, 12);
  assert.deepEqual(SUGGESTED_BROADCASTS.map((b) => b.week), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test("travas de marca: sem aniversário, teste, número longo nem travessão", () => {
  for (const b of SUGGESTED_BROADCASTS) {
    assert.ok(b.title.length > 0, `semana ${b.week}: título vazio`);
    assert.ok(!/anivers/i.test(b.body), `semana ${b.week}: cita aniversário`);
    assert.ok(!/\bteste\b/i.test(b.body), `semana ${b.week}: cita teste`);
    assert.ok(!/\d{4,}/.test(b.body), `semana ${b.week}: tem telefone ou valor`);
    assert.ok(!/[—–]/.test(b.body), `semana ${b.week}: tem travessão`);
    assert.ok(!/@/.test(b.body), `semana ${b.week}: tem e-mail`);
  }
});

test("só a semana 12 fala do mapeamento gratuito e nenhuma fala em avaliação", () => {
  for (const b of SUGGESTED_BROADCASTS) {
    assert.ok(!/avaliação/i.test(b.body), `semana ${b.week}: usa avaliação`);
    assert.equal(/mapeamento/i.test(b.body), b.week === 12, `semana ${b.week}: mapeamento fora do lugar`);
  }
});

test("a semana 10 é a do cupom do Wi-Fi", () => {
  const b = SUGGESTED_BROADCASTS.find((x) => x.week === 10);
  assert.match(b!.body, /Wi-Fi/);
});

test("scheduleSuggestedBroadcasts: 12 recados semanais (7 dias, 10h de Belém) e 3 enquetes", () => {
  const start = new Date("2027-01-12T10:00:00-03:00"); // terça
  const items = scheduleSuggestedBroadcasts(start);
  const recados = items.filter((i) => i.poll_options === null);
  const polls = items.filter((i) => i.poll_options !== null);
  assert.equal(items.length, 15);
  assert.equal(recados.length, 12);
  assert.equal(polls.length, 3);
  assert.equal(new Date(recados[0].scheduled_for).toISOString(), start.toISOString());
  for (let i = 1; i < recados.length; i++) {
    const diff = new Date(recados[i].scheduled_for).getTime() - new Date(recados[i - 1].scheduled_for).getTime();
    assert.equal(diff, 7 * 24 * 60 * 60 * 1000);
  }
  assert.equal(recados[0].title, SUGGESTED_BROADCASTS[0].title);
  assert.equal(recados[11].body, SUGGESTED_BROADCASTS[11].body);
});

test("enquetes: semanas 3, 7 e 11, na quinta às 10h, de 2 a 4 opções", () => {
  assert.deepEqual(SUGGESTED_POLLS.map((p) => p.week), [3, 7, 11]);
  const start = new Date("2027-01-12T10:00:00-03:00");
  const polls = scheduleSuggestedBroadcasts(start).filter((i) => i.poll_options !== null);
  polls.forEach((p, i) => {
    const week = SUGGESTED_POLLS[i].week;
    const expected = new Date(start.getTime() + ((week - 1) * 7 + 2) * 24 * 60 * 60 * 1000);
    assert.equal(new Date(p.scheduled_for).toISOString(), expected.toISOString());
    assert.ok(p.poll_options!.length >= 2 && p.poll_options!.length <= 4);
  });
});

test("enquetes respeitam as travas de marca", () => {
  for (const p of SUGGESTED_POLLS) {
    const text = [p.body, ...p.options].join(" ");
    assert.ok(!/anivers/i.test(text), `semana ${p.week}: cita aniversário`);
    assert.ok(!/\bteste\b/i.test(text), `semana ${p.week}: cita teste`);
    assert.ok(!/avaliação/i.test(text), `semana ${p.week}: usa avaliação`);
    assert.ok(!/\d{4,}/.test(text), `semana ${p.week}: tem número longo`);
    assert.ok(!/[—–@]/.test(text), `semana ${p.week}: travessão ou e-mail`);
    assert.ok(p.options.every((o) => o.length <= 60), `semana ${p.week}: opção longa`);
  }
});
