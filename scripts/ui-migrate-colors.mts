// Troca cor crua do Tailwind pelo token da marca nos arquivos indicados.
//   npm run ui:migrate-colors -- app/recepcao/fila/fila-detail.tsx app/recepcao/pacientes
//   npm run ui:migrate-colors -- --dry app/recepcao      (só mostra, não grava)
// O que não tem tradução segura aparece em "pendente" para decidir à mão.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { migrateSource } from "../lib/ui-audit/color-map.ts";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const targets = args.filter((a) => !a.startsWith("--"));
if (targets.length === 0) {
  console.error("Uso: npm run ui:migrate-colors -- [--dry] <arquivo ou pasta>...");
  process.exit(1);
}

function expand(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return (readdirSync(path, { recursive: true }) as string[])
    .map((p) => join(path, p))
    .filter((p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p) && !p.includes("node_modules"));
}

let changed = 0;
let mappedTotal = 0;
const pending = new Map<string, number>();
for (const file of targets.flatMap(expand)) {
  const source = readFileSync(file, "utf8");
  const r = migrateSource(source);
  for (const t of r.unmapped) pending.set(t, (pending.get(t) ?? 0) + 1);
  if (r.mapped === 0) continue;
  mappedTotal += r.mapped;
  changed++;
  if (!dry) writeFileSync(file, r.output);
  console.log(`${dry ? "[dry] " : ""}${file}: ${r.mapped} trocadas${r.unmapped.length ? `, pendentes: ${r.unmapped.join(" ")}` : ""}`);
}
console.log(`\n${changed} arquivo(s), ${mappedTotal} troca(s)${dry ? " (simulação)" : ""}.`);
if (pending.size) {
  console.log("Pendentes para decidir à mão (token: arquivos):");
  for (const [t, n] of [...pending].sort((a, b) => b[1] - a[1])) console.log(`  ${t}: ${n}`);
}
