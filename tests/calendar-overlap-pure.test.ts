import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutOverlaps } from "../lib/calendar-overlap-pure.ts";

test("cards sem sobreposição ocupam a largura toda", () => {
  const r = layoutOverlaps([
    { id: "a", start: 480, end: 540 },
    { id: "b", start: 540, end: 600 },
  ]);
  assert.deepEqual(r.get("a"), { lane: 0, lanes: 1 });
  assert.deepEqual(r.get("b"), { lane: 0, lanes: 1 });
});

test("dois cards simultâneos dividem em duas faixas", () => {
  const r = layoutOverlaps([
    { id: "a", start: 480, end: 540 },
    { id: "b", start: 480, end: 540 },
  ]);
  assert.deepEqual([r.get("a"), r.get("b")].map((x) => x?.lanes), [2, 2]);
  assert.notEqual(r.get("a")?.lane, r.get("b")?.lane);
});

test("faixa é reaproveitada quando o card anterior já terminou", () => {
  const r = layoutOverlaps([
    { id: "a", start: 480, end: 600 },
    { id: "b", start: 480, end: 510 },
    { id: "c", start: 510, end: 540 },
  ]);
  assert.equal(r.get("a")?.lanes, 2);
  assert.equal(r.get("b")?.lane, r.get("c")?.lane);
});

test("grupos independentes não interferem entre si", () => {
  const r = layoutOverlaps([
    { id: "a", start: 480, end: 540 },
    { id: "b", start: 480, end: 540 },
    { id: "c", start: 600, end: 660 },
  ]);
  assert.deepEqual(r.get("c"), { lane: 0, lanes: 1 });
});
