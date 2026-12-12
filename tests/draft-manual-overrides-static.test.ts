// Invariante de dados: as correções da recepção (coluna manual_overrides) não são apagadas ao chegar arquivo novo.
// Só inspecionável pelo fonte (a ingestão depende de storage e admin client).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ingest = readFileSync("lib/registration-drafts-ingest.ts", "utf8");

test("zerar extracted ao chegar arquivo novo não toca nas correções (coluna própria)", () => {
  assert.ok(ingest.includes("extracted"), "o arquivo lido precisa ser a ingestão que zera extracted");
  assert.doesNotMatch(ingest, /manual_overrides/);
});
