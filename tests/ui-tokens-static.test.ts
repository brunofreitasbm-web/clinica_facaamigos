// tests/ui-tokens-static.test.ts
// Contrato estático de app/globals.css: as classes da marca que o resto do
// sistema consome existem e usam token, nunca hex. Não renderiza nada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("app/globals.css", "utf8");

/** Corpo da primeira regra cujo seletor é exatamente `selector` (com ou sem vírgulas ao redor). */
function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`(?:^|[},\\s])${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css);
  assert.ok(m, `seletor ${selector} não encontrado em globals.css`);
  return m[1];
}

test(".btn-sm é compacto (36px) para linha de tabela e barra de ferramentas", () => {
  assert.match(ruleBody(".btn-sm"), /min-height:\s*36px/);
});

test(".btn-danger usa o tom escuro do status negativo (branco sobre #e83030 dá 4,3:1, abaixo do AA), sem hex", () => {
  const body = ruleBody(".btn-danger");
  assert.match(body, /background:\s*var\(--color-status-negative-text\)/);
  assert.doesNotMatch(body, /#[0-9a-fA-F]{3,6}\b/);
});

test("selos de status usam o par claro/escuro de cada status (AA)", () => {
  for (const status of ["positive", "pending", "negative"]) {
    const body = ruleBody(`.tag-${status}`);
    assert.match(body, new RegExp(`var\\(--color-status-${status}-soft\\)`), `.tag-${status} fundo`);
    assert.match(body, new RegExp(`var\\(--color-status-${status}-text\\)`), `.tag-${status} texto`);
  }
});

test(".tag-info usa o teal da marca (informativo no lugar de azul/roxo)", () => {
  const body = ruleBody(".tag-info");
  assert.match(body, /var\(--color-teal-100\)/);
  assert.match(body, /var\(--color-teal-800\)/);
});

test("ajuda e erro de campo existem; erro reserva espaço e usa o texto de status negativo", () => {
  assert.match(ruleBody(".field-hint"), /var\(--color-ink-faint\)/);
  const err = ruleBody(".field-error");
  assert.match(err, /var\(--color-status-negative-text\)/);
  assert.match(err, /min-height:/);
});

test("foco de teclado visível e global, no petróleo", () => {
  const body = ruleBody(":focus-visible");
  assert.match(body, /outline:\s*2px solid var\(--color-accent\)/);
  assert.match(body, /outline-offset:\s*2px/);
});

test("movimento reduzido zera transição e animação de todos os elementos", () => {
  const m = /@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*?transition-duration:\s*0\.01ms[^@]*?animation-duration:\s*0\.01ms/.exec(css);
  assert.ok(m, "regra global de prefers-reduced-motion não encontrada");
});

test("o rosa não existe mais nos tokens", () => {
  assert.doesNotMatch(css, /--color-pink\s*:/);
  assert.doesNotMatch(css, /--shadow-pink\s*:/);
});

test(".btn-link é botão em forma de link: sublinhado, sem fundo, cor da ação, sem hex", () => {
  const body = ruleBody(".btn.btn-link");
  assert.match(body, /text-decoration:\s*underline/);
  assert.match(body, /background:\s*none/);
  assert.match(body, /color:\s*var\(--color-accent\)/);
  assert.doesNotMatch(body, /#[0-9a-fA-F]{3,6}\b/);
});
