// tests/devolutiva-checklist-pure.test.ts
//
// Checklist do avaliador na devolutiva: itens confirmados na deliberação de 17/12/2026,
// incluindo o termo de recebimento do relatório (última página do relatório).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEVOLUTIVA_CHECKLIST, validateDevolutivaChecklist } from "../lib/devolutiva-checklist-pure.ts";

test("checklist traz os itens confirmados e o termo de recebimento", () => {
  const keys = DEVOLUTIVA_CHECKLIST.map((i) => i.key);
  assert.deepEqual(keys, ["relatorio", "pei", "mural", "pts_mural", "termo"]);
  assert.match(DEVOLUTIVA_CHECKLIST.find((i) => i.key === "termo")!.label, /termo de recebimento/i);
});

test("com todos os itens marcados passa; faltando algum, diz qual", () => {
  assert.equal(validateDevolutivaChecklist(DEVOLUTIVA_CHECKLIST.map((i) => i.key)).ok, true);
  const r = validateDevolutivaChecklist(["relatorio", "pei", "mural", "pts_mural"]);
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.error, /termo de recebimento/i);
});

test("saveDevolutiva exige o checklist no servidor", () => {
  const src = readFileSync(new URL("../app/terapeuta/devolutiva/actions.ts", import.meta.url), "utf8");
  assert.match(src, /validateDevolutivaChecklist\(/);
});
