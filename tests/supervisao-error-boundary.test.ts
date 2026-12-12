// A Supervisão tem uma tela de erro própria: falha em qualquer página mantém o
// menu do módulo e diz o que fazer (regra 5: erro diz a próxima ação).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

test("app/supervisao/error.tsx existe, é Client Component e oferece 'Tentar de novo'", () => {
  assert.ok(existsSync("app/supervisao/error.tsx"), "falta app/supervisao/error.tsx");
  const src = readFileSync("app/supervisao/error.tsx", "utf8");
  assert.match(src, /^"use client";/);
  assert.match(src, /Tentar de novo/);
  assert.match(src, /reset/);
});
