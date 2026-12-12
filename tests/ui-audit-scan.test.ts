// tests/ui-audit-scan.test.ts
// Varredura de padronização visual: cor crua do Tailwind, hex fixo e
// botão/campo feito "na mão" (sem as classes da marca em globals.css).
import { test } from "node:test";
import assert from "node:assert/strict";
import { scanSource } from "../lib/ui-audit/scan.ts";

const kinds = (src: string) => scanSource(src).map((v) => v.kind);

test("acha cada token de cor crua no className com linha e texto", () => {
  const found = scanSource('<div className="bg-slate-100 text-slate-700">');
  assert.equal(found.length, 2);
  assert.deepEqual(
    found.map((v) => [v.kind, v.line, v.text]),
    [
      ["raw-color", 1, "bg-slate-100"],
      ["raw-color", 1, "text-slate-700"],
    ],
  );
});

test("acha cor crua dentro de expressão (ternário), não só em className literal", () => {
  const found = scanSource('<div className={ok ? "bg-emerald-500" : "bg-rose-500"}>');
  assert.deepEqual(
    found.map((v) => v.text),
    ["bg-emerald-500", "bg-rose-500"],
  );
});

test("só conta família crua; token da marca e neutral/teal não contam; variante e opacidade ficam no texto", () => {
  const found = scanSource(
    '<div className="hover:bg-slate-50/60 bg-neutral-100 text-ink bg-status-positive-soft border-teal-300 text-accent-700">',
  );
  assert.equal(found.length, 1);
  assert.equal(found[0].text, "hover:bg-slate-50/60");
});

test("rosa continua sendo cor crua, para o CI barrar se voltar", () => {
  assert.deepEqual(kinds('<b className="bg-pink-600 text-pink-50">'), ["raw-color", "raw-color"]);
});

test("não confunde classe de tamanho nem palavra solta com cor", () => {
  assert.deepEqual(kinds('<p className="text-sm bg-white text-black font-bold">gray text</p>'), []);
});

test("hex de 6 dígitos é violação; isenção na linha anterior com motivo silencia", () => {
  assert.deepEqual(kinds('const c = "#f0196b";'), ["hex-color"]);
  assert.deepEqual(
    kinds('// ui-exempt: react-pdf não lê var CSS\nconst c = "#f0196b";'),
    [],
  );
});

test("isenção vale para a própria linha e só mais uma adiante, não para o resto do arquivo", () => {
  const src =
    'const a = "#aabbcc"; // ui-exempt: PDF\nconst b = "#ddeeff";\nconst c = "#112233";';
  const found = scanSource(src);
  assert.equal(found.length, 1);
  assert.equal(found[0].line, 3);
});

test("botão sem className é violação; com btn ou com expressão não é", () => {
  assert.deepEqual(kinds('<button type="button" onClick={x}>Salvar</button>'), ["bare-button"]);
  assert.deepEqual(kinds('<button className="btn btn-primary">Salvar</button>'), []);
  assert.deepEqual(kinds("<button className={cls}>Salvar</button>"), []);
});

test("botão com className sem btn é violação", () => {
  assert.deepEqual(kinds('<button className="px-4 py-2 rounded">Salvar</button>'), ["bare-button"]);
});

test("tag de botão em várias linhas é lida inteira e `>` dentro de {} não encerra a tag", () => {
  const multi = '<button\n  type="button"\n  className="btn"\n  onClick={() => a > b}\n>';
  assert.deepEqual(kinds(multi), []);
  const bare = '<button\n  type="button"\n  onClick={() => a > b}\n>';
  assert.deepEqual(kinds(bare), ["bare-button"]);
});

test("campo sem a classe input é violação; hidden/checkbox/radio/file/range e input/classe composta passam", () => {
  assert.deepEqual(kinds('<input type="text" />'), ["bare-field"]);
  assert.deepEqual(kinds("<textarea rows={3} />"), ["bare-field"]);
  assert.deepEqual(kinds("<select value={v}>"), ["bare-field"]);
  assert.deepEqual(kinds('<input type="hidden" />'), []);
  assert.deepEqual(kinds('<input type="checkbox" />'), []);
  assert.deepEqual(kinds('<input type="file" />'), []);
  assert.deepEqual(kinds('<input className="input" />'), []);
  assert.deepEqual(kinds('<select className="input input-sm">'), []);
});

test("não confunde componente de nome parecido com o elemento HTML", () => {
  assert.deepEqual(kinds('<ButtonGroup items={a} /><InputMask value={v} />'), []);
});

test("linha reportada é 1-based em arquivo de várias linhas", () => {
  const found = scanSource('<a>\n<b>\n<div className="text-red-500">');
  assert.equal(found[0].line, 3);
});

test("acha cor crua em borda direcional e em divide/ring-offset (sem furo na catraca)", () => {
  const src = '<div className="border-b-slate-200 border-l-rose-500 divide-y-gray-100 ring-offset-red-500">';
  const found = scanSource(src).filter((v) => v.kind === "raw-color").map((v) => v.text);
  assert.deepEqual(found, ["border-b-slate-200", "border-l-rose-500", "divide-y-gray-100", "ring-offset-red-500"]);
});

test("ui-exempt-start / ui-exempt-end isenta um bloco inteiro (paleta de dados escolhida pelo usuário)", () => {
  const src = [
    "// ui-exempt-start: cores que o usuário escolhe e vão para o banco",
    'const PALETA = ["#16a34a", "#dc2626"];',
    'const OUTRA = "bg-red-500";',
    "// ui-exempt-end",
    'const fora = "#2563eb";',
  ].join("\n");
  const found = scanSource(src).map((v) => v.text);
  assert.deepEqual(found, ["#2563eb"]);
});

test("ui-exempt-start sem end isenta só até o fim do arquivo, sem travar", () => {
  const src = ['// ui-exempt-start: motivo', 'const a = "#16a34a";'].join("\n");
  assert.deepEqual(scanSource(src), []);
});
