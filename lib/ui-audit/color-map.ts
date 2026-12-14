// lib/ui-audit/color-map.ts
// Traduz classe de cor crua do Tailwind para o token da marca (DESIGN.md,
// seção "Equivalência de cor"). A cor segue o significado, não o tom.
// `null` = não traduzir sozinho: decisão manual de quem migra a tela.
import { RAW_COLOR_SOURCE } from "./scan.ts";

type Rule = (shade: number) => string | null;
const range = (lo: number, hi: number, value: string): [number, number, string] => [lo, hi, value];
const pick = (bands: [number, number, string][]): Rule => (shade) =>
  bands.find(([lo, hi]) => shade >= lo && shade <= hi)?.[2] ?? null;

const NEUTRAL_FAMILIES = ["slate", "gray", "zinc", "stone"];
const STATUS_FAMILIES: Record<string, "positive" | "pending" | "negative"> = {
  emerald: "positive", green: "positive", lime: "positive",
  amber: "pending", yellow: "pending", orange: "pending",
  red: "negative", rose: "negative",
};
const INFO_FAMILIES = ["blue", "sky", "cyan", "indigo", "violet", "purple", "fuchsia"];

/** Prefixos que não são fundo nem texto: o tom não muda o significado. */
const OTHER_PREFIXES = ["border", "ring", "divide", "outline", "fill", "stroke", "decoration", "from", "via", "to", "shadow", "accent", "caret", "placeholder"];

// bg sólido (300-600) de status fica manual: com texto branco reprova AA (ver DESIGN.md).
// A tradução devolve o sufixo do token (depois de `<prefixo>-`), ou null.
function translate(prefix: string, family: string, shade: number): string | null {
  if (NEUTRAL_FAMILIES.includes(family)) {
    if (prefix === "text") {
      return pick([
        range(800, 950, "ink"),
        range(600, 700, "ink-soft"),
        range(300, 500, "ink-faint"),
      ])(shade);
    }
    return `neutral-${shade === 50 ? 100 : shade === 950 ? 900 : shade}`;
  }

  const status = STATUS_FAMILIES[family];
  if (status) {
    if (prefix === "bg") {
      return pick([
        range(50, 200, `status-${status}-soft`),
        range(700, 950, `status-${status}-text`),
      ])(shade);
    }
    if (prefix === "text") return pick([range(400, 950, `status-${status}-text`)])(shade);
    return OTHER_PREFIXES.includes(prefix) ? `status-${status}` : null;
  }

  if (INFO_FAMILIES.includes(family)) {
    if (prefix === "bg") return pick([range(50, 200, "teal-100")])(shade);
    if (prefix === "text") return pick([range(600, 950, "teal-800")])(shade);
    if (prefix === "border") return pick([range(50, 400, "teal-300")])(shade);
    return null;
  }

  // pink: o rosa saiu da interface em 12/12/2026; sem tradução automática.
  return null;
}

const TOKEN = /^((?:[a-z0-9[\]-]+:)*)(bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|divide(?:-[xy])?|outline|fill|stroke|decoration|from|via|to|shadow|accent|caret|placeholder)-([a-z]+)-(\d+)(\/\d+)?$/;

export function mapColorClass(token: string): string | null {
  const m = TOKEN.exec(token);
  if (!m) return null;
  const [, variants, prefix, family, shade, opacity = ""] = m;
  const target = translate(prefix.split("-")[0], family, Number(shade));
  return target === null ? null : `${variants}${prefix}-${target}${opacity}`;
}

export function migrateSource(source: string): { output: string; mapped: number; unmapped: string[] } {
  let mapped = 0;
  const unmapped: string[] = [];
  const output = source.replace(new RegExp(RAW_COLOR_SOURCE, "g"), (raw) => {
    const to = mapColorClass(raw);
    if (to === null) {
      if (!unmapped.includes(raw)) unmapped.push(raw);
      return raw;
    }
    mapped++;
    return to;
  });
  return { output, mapped, unmapped };
}
