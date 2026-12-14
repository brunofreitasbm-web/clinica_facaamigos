// tests/design-md-sync.test.ts
// DESIGN.md é a fonte que o time e as skills de design leem. Ele não pode
// divergir do globals.css (já divergiu: dizia rosa quando o primário era petróleo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("app/globals.css", "utf8");
const design = readFileSync("DESIGN.md", "utf8");
const frontMatter = design.split(/^---$/m)[1] ?? "";

const cssVar = (name: string) => {
  const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  assert.ok(m, `${name} não encontrado em globals.css`);
  return m[1].toLowerCase();
};

test("front matter do DESIGN.md traz o petróleo com os mesmos valores do globals.css", () => {
  for (const [key, cssName] of [
    ["petroleo", "--color-petroleo"],
    ["petroleo-hover", "--color-petroleo-hover"],
    ["petroleo-active", "--color-petroleo-active"],
  ] as const) {
    const m = new RegExp(`^\\s*${key}:\\s*"(#[0-9a-fA-F]{6})"`, "m").exec(frontMatter);
    assert.ok(m, `${key} ausente no front matter do DESIGN.md`);
    assert.equal(m[1].toLowerCase(), cssVar(cssName), key);
  }
});

test("DESIGN.md não descreve mais o rosa como cor da interface", () => {
  assert.doesNotMatch(frontMatter, /^\s*pink[a-z-]*:/m);
  assert.doesNotMatch(design, /--shadow-pink|--color-pink/);
});

test("DESIGN.md tem a tabela de equivalência de cor e a regra contra cor crua", () => {
  assert.match(design, /^## Equivalência de cor/m);
  assert.match(design, /cor crua do Tailwind/);
  assert.match(design, /npm run ui:audit/);
  for (const family of ["slate", "emerald", "amber", "rose", "indigo"]) {
    assert.match(design, new RegExp(`\`${family}`), `família ${family} na tabela`);
  }
});
