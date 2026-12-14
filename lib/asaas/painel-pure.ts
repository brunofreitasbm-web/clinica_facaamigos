// PURO (sem alias `@/`): números e comparativos do painel de recebimentos do particular.

export type Tom = "bom" | "ruim" | "neutro";
export type Comparativo = { texto: string; tom: Tom };

const num = (v: number | string | null | undefined) => (v == null || v === "" ? 0 : Number(v));
const arredonda = (v: number) => Math.round(v);

/** Variação percentual de `atual` sobre `anterior`; null sem base de comparação. */
export function variacaoPct(atual: number, anterior: number | null | undefined): number | null {
  const base = num(anterior);
  return base > 0 ? ((atual - base) / base) * 100 : null;
}

/** % do emitido que está em atraso (0 sem emissão). */
export function taxaAtraso(emAtraso: number | string, emitido: number | string): number {
  const e = num(emitido);
  return e > 0 ? (num(emAtraso) / e) * 100 : 0;
}

/** Linha de comparativo do KPI: "▲ 12% vs. mês anterior". `melhor` diz qual direção é boa. */
export function comparativoPct(atual: number, anterior: number | null | undefined, melhor: "maior" | "menor"): Comparativo {
  const v = variacaoPct(atual, anterior);
  if (v === null) return { texto: "Sem mês anterior para comparar", tom: "neutro" };
  const r = arredonda(v);
  if (r === 0) return { texto: "= igual ao mês anterior", tom: "neutro" };
  const subiu = r > 0;
  return { texto: `${subiu ? "▲" : "▼"} ${Math.abs(r)}% vs. mês anterior`, tom: subiu === (melhor === "maior") ? "bom" : "ruim" };
}

/** Comparativo em pontos percentuais (taxas) ou dias (prazos). */
export function comparativoAbsoluto(atual: number, anterior: number | null | undefined, unidade: "pp" | "dias", melhor: "maior" | "menor"): Comparativo {
  if (anterior == null) return { texto: "Sem mês anterior para comparar", tom: "neutro" };
  const d = Math.round((atual - num(anterior)) * 10) / 10;
  if (d === 0) return { texto: "= igual ao mês anterior", tom: "neutro" };
  const subiu = d > 0;
  const sufixo = unidade === "pp" ? " p.p." : Math.abs(d) === 1 ? " dia" : " dias";
  return { texto: `${subiu ? "▲" : "▼"} ${String(Math.abs(d)).replace(".", ",")}${sufixo} vs. mês anterior`, tom: subiu === (melhor === "maior") ? "bom" : "ruim" };
}

/** Texto do prazo médio: "2 dias após o vencimento", "no vencimento", "1 dia antes". */
export function rotuloPrazo(dias: number | null | undefined): string {
  if (dias == null) return "—";
  const r = Math.round(dias);
  if (r === 0) return "No vencimento";
  const n = Math.abs(r);
  return `${n} ${n === 1 ? "dia" : "dias"} ${r > 0 ? "após" : "antes do"} ${r > 0 ? "o vencimento" : "vencimento"}`;
}
