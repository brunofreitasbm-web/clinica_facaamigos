// tests/no-dead-recovery-action.test.ts
//
// app/login/staff-recovery-actions.ts não tinha nenhum importador e enviava a
// service_role ao Hub. Foi removido; o fluxo de recuperação de senha de equipe
// vive em /esqueci-senha e /primeiro-acesso. Este teste impede a volta do arquivo
// e de qualquer Server Action que mande a service_role para fora do servidor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

test("staff-recovery-actions.ts não existe mais", () => {
  assert.equal(existsSync("app/login/staff-recovery-actions.ts"), false);
});

test("nenhum arquivo de app/ usa a service_role como Bearer em fetch externo", () => {
  for (const f of walk("app")) {
    const src = readFileSync(f, "utf8");
    assert.doesNotMatch(src, /Bearer \$\{serviceRoleKey\}/, `${f} manda a service_role para fora`);
  }
});
