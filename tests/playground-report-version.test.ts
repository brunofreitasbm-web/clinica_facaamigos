// tests/playground-report-version.test.ts
//
// Relatório de avaliação versionado: v1, v2... sem sobrescrever e em ordem de jornada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextReportVersion, sortReportJourney } from "../lib/playground/report-version-pure.ts";

test("primeiro relatório é a versão 1; os seguintes somam 1", () => {
  assert.equal(nextReportVersion(null), 1);
  assert.equal(nextReportVersion(undefined), 1);
  assert.equal(nextReportVersion(0), 1);
  assert.equal(nextReportVersion(1), 2);
  assert.equal(nextReportVersion(4), 5);
});

test("jornada em ordem cronológica de versão, sem alterar a lista original", () => {
  const rows = [{ version: 3 }, { version: 1 }, { version: 2 }];
  assert.deepEqual(sortReportJourney(rows).map((r) => r.version), [1, 2, 3]);
  assert.deepEqual(rows.map((r) => r.version), [3, 1, 2]);
});

test("emissão: terapeuta avaliador também emite e a versão é gravada no log", () => {
  const src = readFileSync(new URL("../lib/playground/report-actions.ts", import.meta.url), "utf8");
  assert.match(src, /requireStaff\(\["supervisor", "terapeuta"\]\)/);
  assert.match(src, /is_evaluator/);
  assert.match(src, /version: nextReportVersion\(/);
  assert.match(src, /upsert: false/);
});
