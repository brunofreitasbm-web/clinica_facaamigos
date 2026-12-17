// tests/playground-report-due.test.ts
//
// Aviso: devolutiva agendada e relatório de avaliação ainda não emitido.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canSeeReportDueNotice, pickReportDue, reportDueTitle } from "../lib/playground/report-due-pure.ts";

const r = (o: { patientId: string; startsAt: string; seriesId?: string | null; patientName?: string }) => ({
  patientName: "Ana",
  seriesId: "s1" as string | null,
  ...o,
});

test("ordena pela devolutiva mais próxima e tira quem já tem relatório", () => {
  const out = pickReportDue(
    [
      r({ patientId: "b", startsAt: "2026-12-20T14:00:00Z" }),
      r({ patientId: "a", startsAt: "2026-12-18T14:00:00Z" }),
      r({ patientId: "c", startsAt: "2026-12-19T14:00:00Z" }),
    ],
    new Set(["c"]),
  );
  assert.deepEqual(out.map((i) => i.patientId), ["a", "b"]);
});

test("criança com duas devolutivas aparece uma vez, na mais próxima; sem série fica de fora", () => {
  const out = pickReportDue(
    [
      r({ patientId: "a", startsAt: "2026-12-22T14:00:00Z" }),
      r({ patientId: "a", startsAt: "2026-12-18T14:00:00Z" }),
      r({ patientId: "x", startsAt: "2026-12-19T14:00:00Z", seriesId: null }),
    ],
    new Set(),
  );
  assert.equal(out.length, 1);
  assert.equal(out[0].startsAt, "2026-12-18T14:00:00Z");
});

test("só avaliador e supervisão veem; gestor e terapeuta comum não", () => {
  assert.equal(canSeeReportDueNotice("supervisor", false), true);
  assert.equal(canSeeReportDueNotice("terapeuta", true), true);
  assert.equal(canSeeReportDueNotice("terapeuta", false), false);
  assert.equal(canSeeReportDueNotice("gestor", false), false);
  assert.equal(canSeeReportDueNotice(null, true), false);
});

test("título no singular e no plural", () => {
  assert.match(reportDueTitle(1), /^1 relatório de avaliação para emitir/);
  assert.match(reportDueTitle(3), /^3 relatórios de avaliação para emitir/);
});

test("aviso ligado só nos layouts do terapeuta e da supervisão, não do gestor", () => {
  const ler = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.match(ler("app/terapeuta/layout.tsx"), /<ReportDueGate \/>/);
  assert.match(ler("app/supervisao/layout.tsx"), /<ReportDueGate \/>/);
  assert.doesNotMatch(ler("app/gestor/layout.tsx"), /ReportDueGate/);
});
