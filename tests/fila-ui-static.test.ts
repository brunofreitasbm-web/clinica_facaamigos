// tests/fila-ui-static.test.ts
//
// Invariante de negócio da tela da Fila que só dá para proteger lendo o fonte (não há renderização de
// componente neste repo): "Plano autorizou" não grava nem envia nada antes da conferência.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const step = readFileSync("app/recepcao/fila/fila-next-step.tsx", "utf8");

test("plano autorizou só grava depois da confirmação", () => {
  const dialog = /<AuthorizedGuideDialog[\s\S]*?\/>/.exec(step)?.[0] ?? "";
  assert.ok(dialog.length > 0, "o diálogo de guia precisa existir para o teste valer");
  assert.doesNotMatch(dialog, /registerAuthorizedGuide|enableDraftScheduling/);
});
