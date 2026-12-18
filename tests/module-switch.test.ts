// Troca rápida de módulo (botão ao lado da logo): só aparece para quem tem mais de um módulo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { moduleSwitchTargets } from "../lib/module-switch-pure.ts";

test("supervisor na Recepção vai para a Coordenação", () => {
  assert.deepEqual(moduleSwitchTargets("supervisor", "/recepcao/fila"), [{ label: "Coordenação", href: "/supervisao" }]);
});

test("supervisor na Coordenação vai para a Recepção", () => {
  assert.deepEqual(moduleSwitchTargets("supervisor", "/supervisao"), [{ label: "Recepção", href: "/recepcao" }]);
});

test("gestor vê todos os outros módulos", () => {
  const labels = moduleSwitchTargets("gestor", "/gestor/inteligencia").map((t) => t.label);
  assert.deepEqual(labels, ["Coordenação", "Recepção", "Faturamento", "Financeiro", "Terapeuta"]);
  assert.deepEqual(moduleSwitchTargets("gestor", "/recepcao").map((t) => t.label), ["Gestão", "Coordenação", "Faturamento", "Financeiro", "Terapeuta"]);
});

test("recepção, terapeuta e sem papel não veem o botão", () => {
  assert.deepEqual(moduleSwitchTargets("recepcao", "/recepcao"), []);
  assert.deepEqual(moduleSwitchTargets("terapeuta", "/terapeuta"), []);
  assert.deepEqual(moduleSwitchTargets(null, "/recepcao"), []);
});

test("fora dos módulos o botão não aparece", () => {
  assert.deepEqual(moduleSwitchTargets("supervisor", "/at"), []);
  assert.deepEqual(moduleSwitchTargets("supervisor", "/recepcaoX"), []);
  assert.deepEqual(moduleSwitchTargets("gestor", null), []);
});
