import test from "node:test";
import assert from "node:assert/strict";
import {
  WEEKDAY_SHORT_SUN_FIRST,
  WEEKDAY_SHORT_LOWER_SUN_FIRST,
  WEEKDAY_SHORT_MON_FRI,
  WEEKDAY_SHORT_MON_SAT,
} from "../lib/weekday-labels.ts";

// Oráculos: literais originais de cada cópia.
const sunFirst = {
  "app/gestor/inteligencia/operacional/data.ts": ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"],
  "app/gestor/inteligencia/data-quadros.ts": ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"],
  "lib/evaluation-offer-slots.ts": ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"],
};
const lowerSunFirst = {
  "app/recepcao/mini-calendar-picker.tsx": ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"],
  "lib/evaluation-confirmation-pure.ts": ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"],
};
const monFri = {
  "app/familia/page.tsx": ["Seg", "Ter", "Qua", "Qui", "Sex"],
  "app/supervisao/grade-data.ts": ["Seg", "Ter", "Qua", "Qui", "Sex"],
};
const monSat = {
  "app/terapeuta/agenda/week-agenda.tsx": ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"],
  "app/supervisao/evaluation-calendar.tsx": ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"],
};

test("listas compartilhadas são iguais, elemento a elemento, às cópias originais", () => {
  for (const [file, orig] of Object.entries(sunFirst)) assert.deepEqual([...WEEKDAY_SHORT_SUN_FIRST], orig, file);
  for (const [file, orig] of Object.entries(lowerSunFirst)) assert.deepEqual([...WEEKDAY_SHORT_LOWER_SUN_FIRST], orig, file);
  for (const [file, orig] of Object.entries(monFri)) assert.deepEqual([...WEEKDAY_SHORT_MON_FRI], orig, file);
  for (const [file, orig] of Object.entries(monSat)) assert.deepEqual([...WEEKDAY_SHORT_MON_SAT], orig, file);
});

test("indexação e .map produzem o mesmo resultado que o array original", () => {
  for (let i = 0; i < 7; i++) {
    assert.equal(WEEKDAY_SHORT_SUN_FIRST[i], sunFirst["lib/evaluation-offer-slots.ts"][i]);
    assert.equal(WEEKDAY_SHORT_LOWER_SUN_FIRST[i], lowerSunFirst["lib/evaluation-confirmation-pure.ts"][i]);
  }
  assert.deepEqual(WEEKDAY_SHORT_MON_SAT.map((w) => w.toUpperCase()), monSat["app/terapeuta/agenda/week-agenda.tsx"].map((w) => w.toUpperCase()));
  // new Date(...).getUTCDay() indexa a lista de domingo-primeiro: 2025-06-15 é domingo.
  assert.equal(WEEKDAY_SHORT_SUN_FIRST[new Date(Date.UTC(2025, 5, 15, 12)).getUTCDay()], "Dom");
  assert.equal(WEEKDAY_SHORT_LOWER_SUN_FIRST[new Date(Date.UTC(2025, 5, 21, 12)).getUTCDay()], "sáb");
});

test("fora do intervalo devolve undefined, como nos arrays originais", () => {
  assert.equal(WEEKDAY_SHORT_SUN_FIRST[7], undefined);
  assert.equal(WEEKDAY_SHORT_MON_FRI[5], undefined);
  assert.equal(WEEKDAY_SHORT_MON_SAT[6], undefined);
});
