// tests/ui-ratchet.test.ts
// Catraca de padronização visual: a contagem de desvios por módulo só pode cair.
// Cor crua, hex fixo e botão/campo sem classe novos reprovam o CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  collectFiles,
  countViolations,
  moduleOf,
  regressions,
  type Counts,
} from "../lib/ui-audit/ratchet.ts";

const zero = { "raw-color": 0, "hex-color": 0, "bare-button": 0, "bare-field": 0 };

test("moduleOf agrupa por módulo do app, components e lib", () => {
  assert.equal(moduleOf("app/recepcao/pacientes/page.tsx"), "recepcao");
  assert.equal(moduleOf("app/gestor/page.tsx"), "gestor");
  assert.equal(moduleOf("app/page.tsx"), "app-raiz");
  assert.equal(moduleOf("app/globals.css"), "app-raiz");
  assert.equal(moduleOf("components/ui/empty-state.tsx"), "components");
  assert.equal(moduleOf("lib/appointment-status-style.ts"), "lib");
});

test("countViolations soma por módulo e tipo, com todos os tipos presentes", () => {
  const counts = countViolations([
    { path: "app/recepcao/a.tsx", source: '<div className="bg-slate-100 text-red-500"><button>x</button>' },
    { path: "app/recepcao/b.tsx", source: '<input type="text" />' },
    { path: "lib/s.ts", source: 'const c = "#aabbcc";' },
  ]);
  assert.deepEqual(counts, {
    recepcao: { "raw-color": 2, "hex-color": 0, "bare-button": 1, "bare-field": 1 },
    lib: { ...zero, "hex-color": 1 },
  });
});

test("regressions aponta módulo e tipo quando a contagem sobe", () => {
  const current: Counts = { recepcao: { ...zero, "raw-color": 5 } };
  const baseline: Counts = { recepcao: { ...zero, "raw-color": 4 } };
  const msgs = regressions(current, baseline);
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /recepcao/);
  assert.match(msgs[0], /raw-color/);
  assert.match(msgs[0], /5/);
  assert.match(msgs[0], /4/);
});

test("regressions aceita contagem igual ou menor (cair não exige regravar a baseline)", () => {
  const baseline: Counts = { recepcao: { ...zero, "raw-color": 4, "bare-button": 2 } };
  assert.deepEqual(regressions({ recepcao: { ...zero, "raw-color": 4, "bare-button": 2 } }, baseline), []);
  assert.deepEqual(regressions({ recepcao: { ...zero, "raw-color": 1 } }, baseline), []);
});

test("módulo novo fora da baseline conta como baseline zero", () => {
  const msgs = regressions({ novo: { ...zero, "hex-color": 1 } }, {});
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /novo/);
  assert.deepEqual(regressions({ novo: { ...zero } }, {}), []);
});

test("collectFiles varre app, components e lib, sem a própria varredura nem testes", () => {
  const paths = collectFiles(process.cwd()).map((f) => f.path);
  assert.ok(paths.includes("app/globals.css") === false, "css não é varrido");
  assert.ok(paths.some((p) => p.startsWith("app/recepcao/") && p.endsWith(".tsx")));
  assert.ok(paths.some((p) => p.startsWith("components/")));
  assert.ok(paths.some((p) => p.startsWith("app/") && p.endsWith(".ts")), "app/**/*.ts também é varrido");
  assert.ok(paths.some((p) => p.startsWith("lib/") && p.endsWith(".ts")));
  assert.ok(!paths.some((p) => p.startsWith("lib/ui-audit/")));
  assert.ok(!paths.some((p) => p.includes("node_modules")));
});

test("repositório: nenhum módulo piora em relação a scripts/ui-baseline.json", () => {
  const baseline = JSON.parse(readFileSync("scripts/ui-baseline.json", "utf8")) as Counts;
  const current = countViolations(collectFiles(process.cwd()));
  assert.deepEqual(
    regressions(current, baseline),
    [],
    "Cor crua, hex ou controle sem classe novo. Use token/classe do DESIGN.md " +
      "(ex.: text-ink, bg-status-positive-soft, .btn, .input) ou `ui-exempt: <motivo>`. " +
      "Veja o relatório com `npm run ui:audit`.",
  );
});
