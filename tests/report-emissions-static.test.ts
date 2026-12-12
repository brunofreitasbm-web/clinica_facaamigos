import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

test("emitir relatório grava quem emitiu e a função", () => {
  const src = read("lib/playground/report-actions.ts");
  assert.match(src, /admin\.from\("report_emissions"\)\.insert/);
  assert.match(src, /issued_by_role: role/);
});

test("a tabela de emissões não aceita escrita do cliente (sem policy de insert, grant revogado)", () => {
  const sql = read("supabase/migrations/20261212120000_report_emissions.sql");
  assert.doesNotMatch(sql, /create policy report_emissions_insert/);
  assert.match(sql, /revoke insert, update, delete, truncate on report_emissions from authenticated/);
});

test("prontuário tem a aba Relatórios Emitidos depois de Financeiro", () => {
  const src = read("components/prontuario/patient-tabs.tsx");
  assert.ok(src.indexOf("FINANCEIRO_TAB] : []") < src.indexOf("REPORTS_TAB] : []"));
});
