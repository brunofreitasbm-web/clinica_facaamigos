import test from "node:test";
import assert from "node:assert/strict";

import { PLAYGROUND_BLOCKS, blockForTime, capacityMessage, countInBlock, overCapacity, toneForLocation } from "../lib/playground/grid.ts";

test("turnos fixos de 2h: 10h, 14h e 16h", () => {
  assert.deepEqual(
    PLAYGROUND_BLOCKS.map((b) => `${b.start}-${b.end}`),
    ["10:00-12:00", "14:00-16:00", "16:00-18:00"],
  );
  assert.equal(blockForTime("12:00"), null);
  assert.equal(blockForTime("14:00")?.label, "14h às 16h");
  assert.equal(blockForTime("11:30")?.start, "10:00");
  assert.equal(blockForTime("10:00")?.label, "10h às 12h");
  assert.equal(blockForTime("09:00"), null);
  assert.equal(blockForTime("16:00")?.label, "16h às 18h");
  assert.equal(blockForTime("17:59")?.start, "16:00");
  assert.equal(blockForTime("18:00"), null);
});

test("lotação: avisa acima de 2 crianças, sem bloquear", () => {
  const b = PLAYGROUND_BLOCKS[0]!;
  assert.equal(countInBlock(["10:00", "10:00", "12:00"], b), 2);
  assert.equal(overCapacity(2), false);
  assert.equal(overCapacity(3), true);
  assert.equal(capacityMessage(2), null);
  assert.match(capacityMessage(3) ?? "", /no máximo 2/);
});

test("cada local ganha uma cor, repetindo depois da última", () => {
  assert.notEqual(toneForLocation(0).bg, toneForLocation(1).bg);
  assert.equal(toneForLocation(2).bg, toneForLocation(0).bg);
});
