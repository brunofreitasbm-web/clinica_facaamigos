// Painel "Autorizações do plano" (área do gestor): KPIs do mês com comparativo vs mês
// anterior (AGENTS.md regra 1 — nenhum número solto). Puro, testado em tests/.

export type MonthlyRow = {
  mes: string; // AAAA-MM-01
  enviadas: number;
  respondidas: number;
  autorizadas: number;
  parciais: number;
  negadas: number;
  sem_resposta: number;
  dias_ate_resposta: number | null;
};

export type ItemRow = { mes: string; codigo: string; descricao: string | null; pedidas: number; negadas: number };

export type Kpi = {
  key: string;
  label: string;
  value: string;
  /** "▲ 12 p.p. vs nov/26" — a linha compacta de comparativo. */
  comparison: string;
  /** Subiu e isso é bom, subiu e é ruim, ou sem comparação. */
  tone: "bom" | "ruim" | "neutro";
};

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function monthLabel(mes: string): string {
  const [y, m] = mes.split("-").map(Number);
  return `${MESES[m - 1]}/${String(y).slice(2)}`;
}

export function previousMonth(mes: string): string {
  const [y, m] = mes.split("-").map(Number);
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
}

const pct = (part: number, total: number) => (total > 0 ? (part / total) * 100 : null);

function compare(curr: number | null, prev: number | null, unit: "p.p." | "dias" | "", higherIsBetter: boolean, prevLabel: string): Pick<Kpi, "comparison" | "tone"> {
  if (curr === null || prev === null) return { comparison: `sem dado em ${prevLabel} para comparar`, tone: "neutro" };
  const diff = Math.round((curr - prev) * 10) / 10;
  if (diff === 0) return { comparison: `= igual a ${prevLabel}`, tone: "neutro" };
  const arrow = diff > 0 ? "▲" : "▼";
  const better = diff > 0 === higherIsBetter;
  const amount = `${Math.abs(diff).toLocaleString("pt-BR")}${unit ? ` ${unit}` : ""}`;
  return { comparison: `${arrow} ${amount} vs ${prevLabel}`, tone: better ? "bom" : "ruim" };
}

/** KPIs do mês `mes` comparados com o mês anterior. */
export function buildKpis(rows: readonly MonthlyRow[], mes: string): Kpi[] {
  const prevMes = previousMonth(mes);
  const prevLabel = monthLabel(prevMes);
  const cur = rows.find((r) => r.mes === mes);
  const prev = rows.find((r) => r.mes === prevMes);
  const fmtPct = (v: number | null) => (v === null ? "—" : `${Math.round(v)}%`);

  const enviadas = cur?.enviadas ?? 0;
  const enviadasPrev = prev?.enviadas ?? null;
  const integral = pct(cur?.autorizadas ?? 0, cur?.respondidas ?? 0);
  const integralPrev = prev ? pct(prev.autorizadas, prev.respondidas) : null;
  const parcial = pct(cur?.parciais ?? 0, cur?.respondidas ?? 0);
  const parcialPrev = prev ? pct(prev.parciais, prev.respondidas) : null;
  const negada = pct(cur?.negadas ?? 0, cur?.respondidas ?? 0);
  const negadaPrev = prev ? pct(prev.negadas, prev.respondidas) : null;
  const dias = cur?.dias_ate_resposta ?? null;
  const diasPrev = prev?.dias_ate_resposta ?? null;

  return [
    { key: "enviadas", label: "Guias enviadas pelo robô", value: String(enviadas), ...compare(enviadas, enviadasPrev, "", true, prevLabel) },
    { key: "integral", label: "Autorizadas por inteiro", value: fmtPct(integral), ...compare(integral, integralPrev, "p.p.", true, prevLabel) },
    { key: "parcial", label: "Autorizadas em parte", value: fmtPct(parcial), ...compare(parcial, parcialPrev, "p.p.", false, prevLabel) },
    { key: "negada", label: "Negadas", value: fmtPct(negada), ...compare(negada, negadaPrev, "p.p.", false, prevLabel) },
    {
      key: "dias",
      label: "Dias até o plano responder",
      value: dias === null ? "—" : dias.toLocaleString("pt-BR"),
      ...compare(dias, diasPrev, "dias", false, prevLabel),
    },
    { key: "sem_resposta", label: "Ainda sem resposta", value: String(cur?.sem_resposta ?? 0), ...compare(cur?.sem_resposta ?? 0, prev?.sem_resposta ?? null, "", false, prevLabel) },
  ];
}

/** Terapias mais negadas no mês (pelo menos 1 negada), com o mesmo número no mês anterior. */
export function mostDenied(items: readonly ItemRow[], mes: string, limit = 8) {
  const prevMes = previousMonth(mes);
  return items
    .filter((i) => i.mes === mes && i.negadas > 0)
    .sort((a, b) => b.negadas - a.negadas || b.pedidas - a.pedidas)
    .slice(0, limit)
    .map((i) => {
      const before = items.find((p) => p.mes === prevMes && p.codigo === i.codigo);
      return {
        codigo: i.codigo,
        descricao: i.descricao ?? `Terapia ${i.codigo}`,
        negadas: i.negadas,
        pedidas: i.pedidas,
        taxa: Math.round((i.negadas / Math.max(1, i.pedidas)) * 100),
        antes: before ? `${before.negadas} de ${before.pedidas} em ${monthLabel(prevMes)}` : `nenhuma em ${monthLabel(prevMes)}`,
      };
    });
}
