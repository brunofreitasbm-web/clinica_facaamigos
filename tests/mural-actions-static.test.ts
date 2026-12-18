// tests/mural-actions-static.test.ts
// As ações do mural do gestor usam o client de sessão e o admin: cada ação
// exportada precisa conferir o papel (só gestor) antes de qualquer outra coisa.
// tests/actions-require-staff-static.test.ts cobre `requireStaff()` sem
// argumento; aqui o papel é restrito ao gestor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("app/gestor/mural/actions.ts: toda ação exportada começa com requireStaff(['gestor'])", () => {
  const src = readFileSync("app/gestor/mural/actions.ts", "utf8");
  const re = /^export async function (\w+)\(/gm;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(src))) {
    n++;
    const head = src.slice(m.index, m.index + 400);
    assert.match(head, /await requireStaff\(\["gestor"\]\)/, `${m[1]} sem requireStaff(["gestor"])`);
  }
  assert.equal(n, 4);
});
