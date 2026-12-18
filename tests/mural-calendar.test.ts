// tests/mural-calendar.test.ts
// Calendário sugerido do mural: 12 publicações, uma por semana, com as travas
// de marca e de regulação aplicadas ao texto público.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SUGGESTED_BROADCASTS, scheduleSuggestedBroadcasts } from "../lib/mural-calendar.ts";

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

test("scheduleSuggestedBroadcasts: 12 datas, 7 dias de intervalo, 10h de Belém", () => {
  const start = new Date("2027-01-12T10:00:00-03:00");
  const items = scheduleSuggestedBroadcasts(start);
  assert.equal(items.length, 12);
  assert.equal(new Date(items[0].scheduled_for).toISOString(), start.toISOString());
  for (let i = 1; i < items.length; i++) {
    const diff = new Date(items[i].scheduled_for).getTime() - new Date(items[i - 1].scheduled_for).getTime();
    assert.equal(diff, 7 * 24 * 60 * 60 * 1000);
  }
  assert.equal(items[0].title, SUGGESTED_BROADCASTS[0].title);
  assert.equal(items[11].body, SUGGESTED_BROADCASTS[11].body);
});
