// Relatório de padronização visual (cor crua, hex, botão/campo sem classe) por módulo.
//   npm run ui:audit                 → tabela
//   npm run ui:baseline              → regrava scripts/ui-baseline.json com os números atuais
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { KINDS, collectFiles, countViolations, type Counts } from "../lib/ui-audit/ratchet.ts";

const BASELINE = "scripts/ui-baseline.json";
const current = countViolations(collectFiles(process.cwd()));
const baseline: Counts = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};

if (process.argv.includes("--write-baseline")) {
  const sorted: Counts = {};
  for (const mod of Object.keys(current).sort()) sorted[mod] = current[mod];
  writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + "\n");
  console.log(`Baseline gravada em ${BASELINE}`);
}

const pad = (s: string | number, n: number) => String(s).padStart(n);
console.log(`${"módulo".padEnd(16)}${KINDS.map((k) => pad(k, 13)).join("")}  (baseline)`);
const total: Record<string, number> = Object.fromEntries(KINDS.map((k) => [k, 0]));
for (const mod of Object.keys(current).sort()) {
  const row = current[mod];
  for (const k of KINDS) total[k] += row[k];
  const base = baseline[mod] ? KINDS.map((k) => baseline[mod][k]).join("/") : "-";
  console.log(`${mod.padEnd(16)}${KINDS.map((k) => pad(row[k], 13)).join("")}  (${base})`);
}
console.log(`${"TOTAL".padEnd(16)}${KINDS.map((k) => pad(total[k], 13)).join("")}`);
