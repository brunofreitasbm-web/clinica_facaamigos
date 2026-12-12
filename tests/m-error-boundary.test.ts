// O módulo "m" tem uma tela de erro própria: falha em qualquer página diz o que
// fazer (regra 5: erro diz a próxima ação) em vez de cair na tela genérica.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

test("app/m/error.tsx existe, é Client Component e oferece 'Tentar de novo'", () => {
  assert.ok(existsSync("app/m/error.tsx"), "falta app/m/error.tsx");
  const src = readFileSync("app/m/error.tsx", "utf8");
  assert.match(src, /^"use client";/);
  assert.match(src, /Tentar de novo/);
  assert.match(src, /reset/);
});
