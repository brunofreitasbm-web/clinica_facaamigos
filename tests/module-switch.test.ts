// Troca rápida de módulo (botão ao lado da logo): só aparece para quem tem dois módulos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { moduleSwitchTarget } from "../lib/module-switch-pure.ts";

test("supervisor na Recepção vai para a Coordenação", () => {
  assert.deepEqual(moduleSwitchTarget("supervisor", "/recepcao/fila"), { label: "Coordenação", href: "/supervisao" });
});

test("supervisor na Coordenação vai para a Recepção", () => {
  assert.deepEqual(moduleSwitchTarget("supervisor", "/supervisao"), { label: "Recepção", href: "/recepcao" });
});

test("recepção, terapeuta e sem papel não veem o botão", () => {
  assert.equal(moduleSwitchTarget("recepcao", "/recepcao"), null);
  assert.equal(moduleSwitchTarget("terapeuta", "/terapeuta"), null);
  assert.equal(moduleSwitchTarget(null, "/recepcao"), null);
});

test("fora dos dois módulos o botão não aparece", () => {
  assert.equal(moduleSwitchTarget("supervisor", "/at"), null);
  assert.equal(moduleSwitchTarget("supervisor", "/recepcaoX"), null);
  assert.equal(moduleSwitchTarget("supervisor", null), null);
});
