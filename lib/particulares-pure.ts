// Comparativos dos KPIs de particulares. PURO (tests/particulares-pure.test.ts).

/** Linha compacta "▲ 12% vs. mês anterior". */
export function deltaLabel(current: number, previous: number): string {
  if (!previous) return "sem base no mês anterior";
  const pct = Math.round(((current - previous) / previous) * 100);
  return `${pct > 0 ? "▲" : pct < 0 ? "▼" : "="} ${Math.abs(pct)}% vs. mês anterior`;
}

export function percentOf(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

/** Resumo "3 de 8 sessões baixadas" (N = sessões do pacote; sem pacote, só as feitas). */
export function settledSummary(settled: number, done: number, perMonth: number | null): string {
  const total = perMonth ?? done;
  return `${settled} de ${total} sessões baixadas`;
}
