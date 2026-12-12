// tests/ui-color-map.test.ts
// Tradutor de cor crua do Tailwind para os tokens da marca (DESIGN.md).
// A cor segue o significado, não o tom: verde "ok" vira status-positive,
// cinza frio vira neutro quente, azul sólido fica para decisão manual.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mapColorClass, migrateSource } from "../lib/ui-audit/color-map.ts";

const cases: [string, string | null][] = [
  // neutros frios -> texto por papel, o resto -> neutral
  ["text-slate-900", "text-ink"],
  ["text-slate-950", "text-ink"],
  ["text-gray-800", "text-ink"],
  ["text-slate-700", "text-ink-soft"],
  ["text-slate-600", "text-ink-soft"],
  ["text-slate-500", "text-ink-faint"],
  ["text-slate-400", "text-ink-faint"],
  ["text-slate-300", "text-ink-faint"],
  ["text-slate-200", null],
  ["text-slate-100", null],
  ["text-white", null],
  ["bg-slate-50", "bg-neutral-100"],
  ["bg-slate-100", "bg-neutral-100"],
  ["bg-gray-200", "bg-neutral-200"],
  ["border-gray-200", "border-neutral-200"],
  ["border-slate-300", "border-neutral-300"],
  ["bg-slate-950", "bg-neutral-900"],
  ["ring-zinc-400", "ring-neutral-400"],
  // positivo
  ["bg-emerald-50", "bg-status-positive-soft"],
  ["bg-green-200", "bg-status-positive-soft"],
  ["bg-emerald-500", null], // fundo sólido: contraste com texto branco reprova AA, decisão manual
  ["bg-red-500", null],
  ["bg-amber-400", null],
  ["border-b-slate-200", "border-b-neutral-200"],
  ["border-l-rose-500", "border-l-status-negative"],
  ["divide-y-gray-200", "divide-y-neutral-200"],
  ["bg-green-700", "bg-status-positive-text"],
  ["text-emerald-600", "text-status-positive-text"],
  ["text-lime-700", "text-status-positive-text"],
  ["text-emerald-200", null],
  ["border-green-300", "border-status-positive"],
  // pendente
  ["bg-amber-100", "bg-status-pending-soft"],
  ["text-orange-700", "text-status-pending-text"],
  ["ring-yellow-400", "ring-status-pending"],
  // negativo
  ["bg-red-100", "bg-status-negative-soft"],
  ["text-rose-700", "text-status-negative-text"],
  ["border-red-300", "border-status-negative"],
  // informativo -> teal; sólido fica manual
  ["bg-indigo-50", "bg-teal-100"],
  ["bg-blue-100", "bg-teal-100"],
  ["text-indigo-700", "text-teal-800"],
  ["text-sky-900", "text-teal-800"],
  ["border-blue-300", "border-teal-300"],
  ["bg-blue-600", null],
  ["bg-indigo-600", null],
  ["text-blue-400", null],
  ["border-purple-600", null],
  // rosa saiu da interface: não há tradução automática
  ["bg-pink-50", null],
  ["text-pink-600", null],
  // variante e opacidade são preservadas
  ["hover:bg-slate-100/50", "hover:bg-neutral-100/50"],
  ["md:hover:text-slate-700", "md:hover:text-ink-soft"],
  ["focus:border-emerald-500", "focus:border-status-positive"],
  // o que não é cor crua não se toca
  ["text-sm", null],
  ["bg-accent", null],
  ["bg-neutral-100", null],
  ["border-teal-300", null],
  ["text-status-positive-text", null],
  ["rounded-md", null],
];

for (const [input, expected] of cases) {
  test(`mapColorClass(${input}) -> ${expected}`, () => {
    assert.equal(mapColorClass(input), expected);
  });
}

test("migrateSource troca só o que mapeia e devolve o que ficou para decisão manual", () => {
  const r = migrateSource('<p className="text-slate-700 bg-blue-600 text-sm">');
  assert.equal(r.output, '<p className="text-ink-soft bg-blue-600 text-sm">');
  assert.equal(r.mapped, 1);
  assert.deepEqual(r.unmapped, ["bg-blue-600"]);
});

test("migrateSource acha token dentro de expressão e conta repetições", () => {
  const r = migrateSource(
    '<b className={ok ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}>' +
      '<i className="bg-emerald-100">',
  );
  assert.equal(
    r.output,
    '<b className={ok ? "bg-status-positive-soft text-status-positive-text" : "bg-status-negative-soft text-status-negative-text"}>' +
      '<i className="bg-status-positive-soft">',
  );
  assert.equal(r.mapped, 5);
  assert.deepEqual(r.unmapped, []);
});

test("migrateSource não mexe em texto sem cor crua e lista cada pendente uma vez", () => {
  const same = "const a = 1; // text-sm bg-white";
  assert.deepEqual(migrateSource(same), { output: same, mapped: 0, unmapped: [] });
  const r = migrateSource('<a className="bg-blue-600"><b className="bg-blue-600">');
  assert.deepEqual(r.unmapped, ["bg-blue-600"]);
});
