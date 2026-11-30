import test from "node:test";
import assert from "node:assert/strict";

const PARQUE = "11111111-1111-1111-1111-111111111111";
const BOSQUE = "5fc99a57-81ee-4232-a105-1fcb4634cef4";
import { PLAYGROUND_BLOCKS_BY_UNIT, blockForTime, blocksForUnit, capacityMessage, countInBlock, overCapacity } from "../lib/playground/grid.ts";

test("turnos fixos de 2h: 10h, 14h e 16h", () => {
  assert.deepEqual(
    blocksForUnit(PARQUE).map((b) => `${b.start}-${b.end}`),
    ["10:00-12:00", "14:00-16:00", "16:00-18:00"],
  );
  assert.equal(blockForTime(PARQUE, "12:00"), null);
  assert.equal(blockForTime(PARQUE, "14:00")?.label, "14h às 16h");
  assert.equal(blockForTime(PARQUE, "11:30")?.start, "10:00");
  assert.equal(blockForTime(PARQUE, "10:00")?.label, "10h às 12h");
  assert.equal(blockForTime(PARQUE, "09:00"), null);
  assert.equal(blockForTime(PARQUE, "16:00")?.label, "16h às 18h");
  assert.equal(blockForTime(PARQUE, "17:59")?.start, "16:00");
  assert.equal(blockForTime(PARQUE, "18:00"), null);
});

test("lotação: avisa acima de 2 crianças, sem bloquear", () => {
  const b = blocksForUnit(PARQUE)[0]!;
  assert.equal(countInBlock(PARQUE, ["10:00", "10:00", "12:00"], b), 2);
  assert.equal(overCapacity(2), false);
  assert.equal(overCapacity(3), true);
  assert.equal(capacityMessage(2), null);
  assert.match(capacityMessage(3) ?? "", /no máximo 2/);
});

test("grade é por unidade: mudar uma não afeta a outra", () => {
  const original = PLAYGROUND_BLOCKS_BY_UNIT[BOSQUE];
  try {
    PLAYGROUND_BLOCKS_BY_UNIT[BOSQUE] = original!.slice(0, 2);
    assert.equal(blockForTime(BOSQUE, "16:00"), null);
    assert.equal(blockForTime(PARQUE, "16:00")?.label, "16h às 18h");
  } finally {
    PLAYGROUND_BLOCKS_BY_UNIT[BOSQUE] = original!;
  }
  assert.equal(blocksForUnit("desconhecida").length, 3);
});
