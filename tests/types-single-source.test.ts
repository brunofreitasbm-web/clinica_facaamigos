import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Oráculo: as formas locais que existiam em dezenas de arquivos antes da onda 2.
const ORACLE_ACTION_RESULT = "type ActionResult = { success: true } | { success: false; error: string };";
const ORACLE_SUPA = "type Supa = SupabaseClient<Database>;";

const ROOT = join(import.meta.dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

const files = ["app", "lib", "components"].flatMap((d) => {
  try {
    return walk(join(ROOT, d));
  } catch {
    return [];
  }
});
const rel = (p: string) => p.slice(ROOT.length + 1);

test("lib/action-result.ts exporta exatamente a forma original", () => {
  const src = readFileSync(join(ROOT, "lib/action-result.ts"), "utf8");
  assert.equal(src.trim(), `export ${ORACLE_ACTION_RESULT}`);
});

test("lib/supa.ts exporta exatamente a forma original, só com import type", () => {
  const src = readFileSync(join(ROOT, "lib/supa.ts"), "utf8");
  assert.ok(src.includes(`export ${ORACLE_SUPA}`));
  const imports = src.split("\n").filter((l) => l.startsWith("import"));
  assert.ok(imports.length === 2 && imports.every((l) => l.startsWith("import type ")));
  assert.ok(!src.includes("@/"));
});

test("nenhum arquivo repete a declaração local idêntica de ActionResult", () => {
  const offenders = files
    .filter((f) => rel(f) !== "lib/action-result.ts")
    .filter((f) => readFileSync(f, "utf8").split("\n").includes(ORACLE_ACTION_RESULT));
  assert.deepEqual(offenders.map(rel), []);
});

test("nenhum arquivo repete a declaração local idêntica de Supa", () => {
  const offenders = files
    .filter((f) => rel(f) !== "lib/supa.ts")
    .filter((f) => readFileSync(f, "utf8").split("\n").includes(ORACLE_SUPA));
  assert.deepEqual(offenders.map(rel), []);
});

test("quem importa ActionResult de lib/action-result não o declara também", () => {
  for (const f of files) {
    if (rel(f) === "lib/action-result.ts") continue;
    const src = readFileSync(f, "utf8");
    if (!/^import type \{ ActionResult \} from "@\/lib\/action-result";$/m.test(src)) continue;
    assert.ok(!/^(export )?type ActionResult\b/m.test(src), `${rel(f)} declara e importa ActionResult`);
  }
});

test("imports de lib/action-result e lib/supa são sempre import type", () => {
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/^import .*from "@\/lib\/(action-result|supa)";$/gm)) {
      assert.ok(m[0].startsWith("import type "), `${rel(f)}: ${m[0]}`);
    }
  }
});
