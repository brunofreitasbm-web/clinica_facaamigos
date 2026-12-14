// Onda 7: todo módulo de quadros (gestor, faturamento, financeiro) e cada tela
// com consulta própria tem loading.tsx (skeleton) e error.tsx com próxima ação.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const ROTAS_COM_CONSULTA = [
  "app/gestor/nps",
  "app/gestor/ouvidoria",
  "app/gestor/maturidade",
  "app/gestor/relatorios",
  "app/gestor/incentivo",
  "app/gestor/financeiro-hub",
  "app/faturamento/competencias",
  "app/faturamento/glosas",
  "app/faturamento/repasses",
  "app/faturamento/metricas",
];

for (const dir of ROTAS_COM_CONSULTA) {
  test(`${dir}/loading.tsx mostra skeleton em português`, () => {
    const file = `${dir}/loading.tsx`;
    assert.ok(existsSync(file), `falta ${file}`);
    const src = readFileSync(file, "utf8");
    assert.match(src, /ModuleSkeleton/);
    assert.match(src, /Carregando/);
  });
}

for (const dir of ["app/gestor", "app/faturamento", "app/financeiro"]) {
  test(`${dir}/error.tsx é Client Component, diz o que fazer e oferece 'Tentar de novo'`, () => {
    const file = `${dir}/error.tsx`;
    assert.ok(existsSync(file), `falta ${file}`);
    const src = readFileSync(file, "utf8");
    assert.match(src, /^"use client";/);
    assert.match(src, /Tentar de novo/);
    assert.match(src, /reset/);
  });
}

test("rotas de relatório e NPS têm error.tsx próprio para isolar a falha na seção", () => {
  for (const dir of ["app/gestor/nps", "app/gestor/financeiro-hub", "app/faturamento/repasses"]) {
    const file = `${dir}/error.tsx`;
    assert.ok(existsSync(file), `falta ${file}`);
    assert.match(readFileSync(file, "utf8"), /Tentar de novo/);
  }
});
