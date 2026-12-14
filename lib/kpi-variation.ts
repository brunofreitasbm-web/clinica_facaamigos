// Regra 1 do projeto (AGENTS.md): todo KPI de BI tem comparativo. Esta é a conta
// pura por trás do `KpiCard` (components/kpi-card.tsx): variação do valor atual
// contra uma base (mês/período anterior), pronta para virar "▲ 12% vs. mês anterior".
// Sem React e sem dependências, para rodar também em `node --test`.

export const NO_BASE_TEXT = "sem base de comparação";

export type KpiTrend = "up" | "down" | "flat" | "none";
export type KpiTone = "positive" | "negative" | "neutral";

export type KpiComparison = {
  /** false quando não há base confiável (ausente, zero no modo %, não numérica). */
  hasBase: boolean;
  trend: KpiTrend;
  /** Cor semântica; a seta e o texto carregam o mesmo sentido (não depende só de cor). */
  tone: KpiTone;
  /** Variação percentual (modo "pct"); null sem base ou no modo absoluto. */
  pct: number | null;
  /** atual − base; null sem base. */
  delta: number | null;
  /** Linha compacta exibida no card: "▲ 12% vs. mês anterior". */
  text: string;
  /** Leitura para leitor de tela: "alta de 12% em relação ao mês anterior". */
  srText: string;
};

export type VariationOptions = {
  /** Como o período de base é chamado na linha. Padrão: "período anterior". */
  reference?: string;
  /** true (padrão): subir é bom. false: subir é ruim (glosa, prazo). null: sempre neutro. */
  higherIsBetter?: boolean | null;
  /** "pct" (padrão) divide pela base; "abs" mostra a diferença (p.p., min, h) e aceita base zero. */
  mode?: "pct" | "abs";
  /** Sufixo da diferença no modo "abs", com o espaço: " p.p.", " min", " h". */
  unit?: string;
};

const ARROW: Record<Exclude<KpiTrend, "none">, string> = { up: "▲", down: "▼", flat: "=" };

function isNum(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function noBase(): KpiComparison {
  return { hasBase: false, trend: "none", tone: "neutral", pct: null, delta: null, text: NO_BASE_TEXT, srText: NO_BASE_TEXT };
}

function toneFor(trend: KpiTrend, higherIsBetter: boolean | null): KpiTone {
  if (trend === "flat" || trend === "none" || higherIsBetter === null) return "neutral";
  const good = trend === "up" ? higherIsBetter : !higherIsBetter;
  return good ? "positive" : "negative";
}

export function computeVariation(
  current: number | null | undefined,
  previous: number | null | undefined,
  options: VariationOptions = {},
): KpiComparison {
  const { reference = "período anterior", higherIsBetter = true, mode = "pct", unit = "" } = options;
  if (!isNum(current) || !isNum(previous)) return noBase();

  const delta = current - previous;

  let magnitude: number;
  let pct: number | null = null;
  if (mode === "abs") {
    magnitude = round1(Math.abs(delta));
  } else {
    if (previous === 0) return noBase();
    pct = round1((delta / Math.abs(previous)) * 100);
    magnitude = Math.abs(pct);
  }

  const trend: KpiTrend = magnitude === 0 ? "flat" : delta > 0 ? "up" : "down";
  const tone = toneFor(trend, higherIsBetter);
  const shown = mode === "abs" ? `${magnitude}${unit}` : `${magnitude}%`;

  if (trend === "flat") {
    return {
      hasBase: true,
      trend,
      tone,
      pct: mode === "abs" ? null : 0,
      delta,
      text: `${ARROW.flat} sem variação vs. ${reference}`,
      srText: `sem variação em relação ao ${reference}`,
    };
  }

  return {
    hasBase: true,
    trend,
    tone,
    pct,
    delta,
    text: `${ARROW[trend]} ${shown} vs. ${reference}`,
    srText: `${trend === "up" ? "alta" : "queda"} de ${shown} em relação ao ${reference}`,
  };
}
