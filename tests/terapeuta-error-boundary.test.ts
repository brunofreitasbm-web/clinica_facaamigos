// A Terapeuta tem uma tela de erro própria: falha em qualquer página mantém o
// menu do módulo e diz o que fazer (regra 5: erro diz a próxima ação).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

test("app/terapeuta/error.tsx existe, é Client Component e oferece 'Tentar de novo'", () => {
  assert.ok(existsSync("app/terapeuta/error.tsx"), "falta app/terapeuta/error.tsx");
  const src = readFileSync("app/terapeuta/error.tsx", "utf8");
  assert.match(src, /^"use client";/);
  assert.match(src, /Tentar de novo/);
  assert.match(src, /reset/);
});
