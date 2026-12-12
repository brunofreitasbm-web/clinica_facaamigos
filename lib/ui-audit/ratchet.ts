// lib/ui-audit/ratchet.ts
// Catraca: guarda a contagem de desvios por módulo (scripts/ui-baseline.json)
// e reprova quando ela sobe. Só ferramenta de CI; o app não importa isto.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { scanSource, type UiViolationKind } from "./scan.ts";

export type Counts = Record<string, Record<UiViolationKind, number>>;

export const KINDS: UiViolationKind[] = ["raw-color", "hex-color", "bare-button", "bare-field"];

/** `app/recepcao/x/y.tsx` → `recepcao`; `app/page.tsx` → `app-raiz`; `lib/a.ts` → `lib`. */
export function moduleOf(relPath: string): string {
  const parts = relPath.split("/");
  if (parts[0] === "app") return parts.length > 2 ? parts[1] : "app-raiz";
  return parts[0];
}

export function countViolations(files: { path: string; source: string }[]): Counts {
  const counts: Counts = {};
  for (const file of files) {
    const mod = moduleOf(file.path);
    counts[mod] ??= { "raw-color": 0, "hex-color": 0, "bare-button": 0, "bare-field": 0 };
    for (const v of scanSource(file.source)) counts[mod][v.kind]++;
  }
  return counts;
}

/** Mensagens para cada módulo/tipo cuja contagem passou da baseline. Cair é permitido. */
export function regressions(current: Counts, baseline: Counts): string[] {
  const messages: string[] = [];
  for (const mod of Object.keys(current).sort()) {
    for (const kind of KINDS) {
      const now = current[mod][kind];
      const before = baseline[mod]?.[kind] ?? 0;
      if (now > before) messages.push(`${mod}: ${kind} subiu de ${before} para ${now}`);
    }
  }
  return messages;
}

const SCAN_ROOTS = ["app", "components", "lib"];

/** Arquivos de interface que a varredura cobre (caminhos relativos, com `/`). */
export function collectFiles(root: string): { path: string; source: string }[] {
  const files: { path: string; source: string }[] = [];
  for (const dir of SCAN_ROOTS) {
    let entries: string[];
    try {
      entries = readdirSync(join(root, dir), { recursive: true }) as string[];
    } catch {
      continue;
    }
    for (const entry of entries) {
      const rel = `${dir}/${entry}`.split("\\").join("/");
      if (rel.includes("node_modules") || rel.includes("/.next/")) continue;
      if (rel.startsWith("lib/ui-audit/")) continue;
      if (/\.test\.tsx?$/.test(rel)) continue;
      const wanted = dir === "lib" ? /\.tsx?$/.test(rel) : rel.endsWith(".tsx");
      if (!wanted) continue;
      files.push({ path: rel, source: readFileSync(join(root, rel), "utf8") });
    }
  }
  return files;
}
