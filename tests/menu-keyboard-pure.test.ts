// Navegação por teclado dos menus (função pura): setas, Home/End, digitação e Esc.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextMenuIndex, typeaheadIndex, isMenuOpenKey } from "../lib/menu-keyboard.ts";

test("seta para baixo avança e dá a volta no fim", () => {
  assert.equal(nextMenuIndex("ArrowDown", 0, 3), 1);
  assert.equal(nextMenuIndex("ArrowDown", 2, 3), 0);
});

test("seta para cima volta e dá a volta no início", () => {
  assert.equal(nextMenuIndex("ArrowUp", 2, 3), 1);
  assert.equal(nextMenuIndex("ArrowUp", 0, 3), 2);
});

test("sem item focado (-1): baixo vai ao primeiro, cima ao último", () => {
  assert.equal(nextMenuIndex("ArrowDown", -1, 4), 0);
  assert.equal(nextMenuIndex("ArrowUp", -1, 4), 3);
});

test("Home e End vão às pontas", () => {
  assert.equal(nextMenuIndex("Home", 2, 5), 0);
  assert.equal(nextMenuIndex("End", 1, 5), 4);
});

test("outras teclas e menu vazio não movem o foco", () => {
  assert.equal(nextMenuIndex("a", 0, 3), null);
  assert.equal(nextMenuIndex("Enter", 0, 3), null);
  assert.equal(nextMenuIndex("ArrowDown", -1, 0), null);
});

test("digitar uma letra vai ao próximo item que começa com ela, ignorando acento e caixa", () => {
  const labels = ["Reagendamentos", "Lista de espera", "Reuniões", "Ágenda"];
  assert.equal(typeaheadIndex(labels, "r", 0), 2);
  assert.equal(typeaheadIndex(labels, "R", 2), 0);
  assert.equal(typeaheadIndex(labels, "a", 0), 3);
  assert.equal(typeaheadIndex(labels, "z", 0), null);
  assert.equal(typeaheadIndex(labels, "", 0), null);
});

test("teclas que abrem o menu a partir do gatilho e qual item recebe o foco", () => {
  assert.deepEqual(isMenuOpenKey("ArrowDown"), { focus: "first" });
  assert.deepEqual(isMenuOpenKey("ArrowUp"), { focus: "last" });
  assert.equal(isMenuOpenKey("Tab"), null);
});
