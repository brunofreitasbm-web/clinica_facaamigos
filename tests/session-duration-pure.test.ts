import { test } from "node:test";
import assert from "node:assert/strict";
import { isParticularCoverage, sessionDurationMinutes, sliceSlots } from "../lib/session-duration-pure.ts";
import { generateSlotsForShift } from "../lib/pts-slots.ts";

test("particular é is_private sem convênio identificado", () => {
  assert.equal(isParticularCoverage([{ is_private: true, insurer_id: null }]), true);
  assert.equal(isParticularCoverage([{ is_private: true }, { is_private: false, insurer_id: "i1" }]), false);
  assert.equal(isParticularCoverage([]), false);
  assert.equal(isParticularCoverage(null), false);
});

test("particular dura 60 min em qualquer terapia; convênio segue o tipo", () => {
  assert.equal(sessionDurationMinutes({ isParticular: true, typeDurationMinutes: 40 }), 60);
  assert.equal(sessionDurationMinutes({ isParticular: true, typeDurationMinutes: 30 }), 60);
  assert.equal(sessionDurationMinutes({ isParticular: false, typeDurationMinutes: 30 }), 30);
  assert.equal(sessionDurationMinutes({ isParticular: false }), 40);
});

test("Treino ABA mantém o bloco do tipo, mesmo particular", () => {
  assert.equal(sessionDurationMinutes({ isParticular: true, typeDurationMinutes: 120, abaRole: "treino" }), 120);
});

test("slots de 1h no turno da manhã para particular", () => {
  assert.deepEqual(generateSlotsForShift("MANHA", 60), ["08:00 - 09:00", "09:00 - 10:00", "10:00 - 11:00", "11:00 - 12:00"]);
  assert.deepEqual(sliceSlots("14:00", "15:30", 60), ["14:00 - 15:00"]);
});
