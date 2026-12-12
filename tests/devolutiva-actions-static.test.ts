// Travas estáticas da devolutiva: o avaliador não acessa o PTS, então estas actions (client admin)
// são o único portão. Cada uma precisa conferir quem chama antes de qualquer outra coisa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("app/terapeuta/devolutiva/actions.ts", "utf8");

function body(name: string) {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `${name} não encontrada`);
  return src.slice(start, start + 700);
}

test("saveDevolutiva: portão de papel primeiro, e terapeuta precisa ser avaliador", () => {
  const b = body("saveDevolutiva");
  assert.match(b, /await requireStaff\(\["terapeuta", "supervisor"\]\)/);
  assert.match(b, /is_evaluator/);
});

test("unlockFamilyAvailability: só supervisão, com motivo", () => {
  const b = body("unlockFamilyAvailability");
  assert.match(b, /await requireStaff\(\["supervisor"\]\)/);
  assert.match(b, /motivo/);
});

test("createTreatmentPlan confere a disponibilidade travada no servidor", () => {
  const plan = readFileSync("app/supervisao/planos/novo/actions.ts", "utf8");
  assert.match(plan, /checkRowFitsAvailability/);
  assert.match(plan, /\.is\("unlocked_at", null\)/);
});
