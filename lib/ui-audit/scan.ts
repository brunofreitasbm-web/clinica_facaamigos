// lib/ui-audit/scan.ts
// Varredura de padronização visual (ver docs/superpowers/specs/2026-12-12-padronizacao-visual-design.md).
// Função pura: recebe o texto de um arquivo e devolve o que foge da marca.

export type UiViolationKind = "raw-color" | "hex-color" | "bare-button" | "bare-field";

export interface UiViolation {
  kind: UiViolationKind;
  /** 1-based. */
  line: number;
  text: string;
}

const FAMILIES =
  "slate|gray|zinc|stone|red|orange|amber|yellow|lime|green|emerald|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const PREFIXES =
  "bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|divide(?:-[xy])?|outline|fill|stroke|decoration|from|via|to|shadow|accent|caret|placeholder";
const SHADES = "50|100|200|300|400|500|600|700|800|900|950";

// neutral, teal, accent e status-* ficam de fora de propósito: já são da marca.
export const RAW_COLOR_SOURCE = `(?<![\\w-])(?:[a-z0-9\\[\\]-]+:)*(?:${PREFIXES})-(?:${FAMILIES})-(?:${SHADES})(?:/\\d+)?(?![\\w-])`;
const RAW_COLOR = new RegExp(RAW_COLOR_SOURCE, "g");
const HEX_COLOR = /#[0-9a-fA-F]{6}(?![0-9a-zA-Z])/g;
const FORM_TAG = /<(button|input|select|textarea)(?=[\s/>])/g;
const NON_TEXT_INPUT_TYPE = /\btype\s*=\s*["'](?:hidden|checkbox|radio|file|range)["']/;
const CLASS_NAME = /\bclassName\s*=\s*(\{|"([^"]*)"|'([^']*)')/;

/** Lê a tag de abertura a partir de `<`, até o primeiro `>` fora de chaves. */
function readOpeningTag(source: string, start: number): string {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") depth++;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === ">" && depth === 0) return source.slice(start, i + 1);
  }
  return source.slice(start);
}

/** `btn`/`btn-*` para botão; `input`/`input-*` para campo. */
function hasBrandClass(classes: string, base: "btn" | "input"): boolean {
  return classes
    .split(/\s+/)
    .some((token) => token === base || token.startsWith(`${base}-`));
}

function lineOf(lineStarts: number[], index: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

export function scanSource(source: string): UiViolation[] {
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === "\n") lineStarts.push(i + 1);

  // Isenção: `ui-exempt: <motivo>` vale para a própria linha e para a seguinte.
  // Bloco: de `ui-exempt-start:` até `ui-exempt-end` (ou o fim do arquivo).
  const exempt = new Set<number>();
  let inBlock = false;
  source.split("\n").forEach((text, i) => {
    if (text.includes("ui-exempt-start:")) inBlock = true;
    if (inBlock) exempt.add(i + 1);
    if (text.includes("ui-exempt-end")) inBlock = false;
    if (text.includes("ui-exempt:")) {
      exempt.add(i + 1);
      exempt.add(i + 2);
    }
  });

  const found: { index: number; violation: UiViolation }[] = [];
  const add = (index: number, kind: UiViolationKind, text: string) => {
    const line = lineOf(lineStarts, index);
    if (exempt.has(line)) return;
    found.push({ index, violation: { kind, line, text } });
  };

  for (const m of source.matchAll(RAW_COLOR)) add(m.index, "raw-color", m[0]);
  for (const m of source.matchAll(HEX_COLOR)) add(m.index, "hex-color", m[0]);

  for (const m of source.matchAll(FORM_TAG)) {
    const tagName = m[1];
    const tag = readOpeningTag(source, m.index);
    if (tagName === "input" && NON_TEXT_INPUT_TYPE.test(tag)) continue;

    const cls = CLASS_NAME.exec(tag);
    // className={...}: não dá para saber o que sai dali, então não acusa.
    if (cls && cls[1] === "{") continue;
    const classes = cls ? (cls[2] ?? cls[3] ?? "") : "";
    const base = tagName === "button" ? "btn" : "input";
    if (hasBrandClass(classes, base)) continue;

    add(m.index, tagName === "button" ? "bare-button" : "bare-field", `<${tagName}`);
  }

  return found.sort((a, b) => a.index - b.index).map((f) => f.violation);
}
