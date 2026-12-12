// tests/page-header-static.test.ts
//
// O cabeçalho interno das telas é ÚNICO (components/page-header.tsx). Página de módulo
// com <h1 cru volta a ter três padrões diferentes de título. O teste trava a regressão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const MODULES = ["gestor", "recepcao", "supervisao", "faturamento", "financeiro", "at", "terapeuta"];

// Telas em que o h1 é a identidade do registro ou de um fluxo próprio (ficha, mobile, assinatura).
const ALLOWED = new Set([
  "app/recepcao/pacientes/[id]/registration-section.tsx",
  "app/recepcao/pacientes/[id]/registration-section.tsx",
  "app/recepcao/pacientes/[id]/gestao/patient-header-panel.tsx",
  "app/gestor/pacientes/[id]/layout.tsx",
  // Layout próprio: painel com várias ações, cartaz de impressão, home e fluxos mobile do terapeuta.
  "app/supervisao/planos-panel.tsx",
  "app/supervisao/recursos/qr-checkin/page.tsx",
  "app/terapeuta/page.tsx",
  "app/terapeuta/metricas/page.tsx",
  "app/terapeuta/repasse/page.tsx",
  "app/terapeuta/avaliacao-naturalistica/[visitId]/page.tsx",
  "app/terapeuta/evolucao/[appointmentId]/page.tsx",
  "app/terapeuta/evolucao/[appointmentId]/evolution-form.tsx",
  "app/terapeuta/evolucao/[appointmentId]/historico/page.tsx",
]);

function walk(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(name)) out.push(p.replace(/\\/g, "/"));
  }
  return out;
}

test("páginas de módulo usam PageHeader, não <h1 cru", () => {
  const offenders: string[] = [];
  for (const m of MODULES) {
    for (const file of walk(join("app", m))) {
      if (ALLOWED.has(file)) continue;
      if (/<h1[\s>]/.test(readFileSync(file, "utf8"))) offenders.push(file);
    }
  }
  assert.deepEqual(offenders, [], "use <PageHeader> de @/components/page-header");
});
