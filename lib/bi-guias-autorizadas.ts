import { CLINIC_TIMEZONE } from "./constants.ts";
import { civilDateInTimeZone } from "./timezone.ts";

// Guia "autorizada" = já aprovada pelo plano. Pendente e negada ficam de fora;
// ativa, esgotada e vencida são guias que o plano autorizou em algum momento.
export const AUTHORIZED_GUIDE_STATUSES = ["ativa", "esgotada", "vencida"] as const;

export type GuiaAutorizadaRow = {
  id: string;
  insurerId: string | null;
  insurerName: string;
  /** Mês civil (America/Sao_Paulo) da autorização, formato YYYY-MM. */
  month: string;
  sessions: number;
  /** Sessões autorizadas × preço vigente do procedimento; null = sem preço na tabela do plano. */
  value: number | null;
};

export type PriceRow = { insurerId: string; procedureCode: string; price: number; validFrom: string; validTo: string | null };

/** Preço vigente (por sessão) do procedimento no plano, na data civil da autorização. */
export function priceFor(prices: PriceRow[], insurerId: string | null, procedureCode: string, civilDate: string): number | null {
  if (!insurerId) return null;
  const hit = prices.find(
    (p) =>
      p.insurerId === insurerId &&
      p.procedureCode === procedureCode &&
      p.validFrom <= civilDate &&
      (!p.validTo || p.validTo >= civilDate),
  );
  return hit ? hit.price : null;
}

export type GuiasFilter = { scope: "total" | "month"; insurerId: string | "all" };

export type GuiasSummary = {
  guides: number;
  sessions: number;
  /** Guias autorizadas no mês atual / anterior, no mesmo filtro de plano. */
  thisMonth: number;
  prevMonth: number;
  /** null quando o mês anterior não tem base de comparação. */
  deltaPct: number | null;
  /** Valor autorizado (guias com preço) no filtro, e comparativo mensal no mesmo plano. */
  value: number;
  unpricedGuides: number;
  valueThisMonth: number;
  valuePrevMonth: number;
  valueDeltaPct: number | null;
  byInsurer: { insurerId: string | null; insurerName: string; guides: number; sessions: number; value: number }[];
};

export function monthKey(instant: Date): string {
  return civilDateInTimeZone(instant, CLINIC_TIMEZONE).slice(0, 7);
}

export function previousMonthKey(key: string): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function toGuiaRow(r: {
  id: string;
  approved_at: string | null;
  created_at: string;
  sessions_authorized: number;
  insurerId: string | null;
  insurerName: string | null;
  price: number | null;
}): GuiaAutorizadaRow {
  return {
    id: r.id,
    insurerId: r.insurerId,
    insurerName: r.insurerName ?? "Particular / sem plano",
    month: monthKey(new Date(r.approved_at ?? r.created_at)),
    sessions: r.sessions_authorized,
    value: r.price == null ? null : r.price * r.sessions_authorized,
  };
}

const sumValue = (rows: GuiaAutorizadaRow[]) => rows.reduce((s, r) => s + (r.value ?? 0), 0);

export function summarizeGuias(rows: GuiaAutorizadaRow[], filter: GuiasFilter, now: Date): GuiasSummary {
  const cur = monthKey(now);
  const prev = previousMonthKey(cur);
  const byPlan = filter.insurerId === "all" ? rows : rows.filter((r) => (r.insurerId ?? "none") === filter.insurerId);
  const scoped = filter.scope === "month" ? byPlan.filter((r) => r.month === cur) : byPlan;

  const thisMonth = byPlan.filter((r) => r.month === cur).length;
  const prevMonth = byPlan.filter((r) => r.month === prev).length;

  const valueThisMonth = sumValue(byPlan.filter((r) => r.month === cur));
  const valuePrevMonth = sumValue(byPlan.filter((r) => r.month === prev));

  const acc = new Map<
    string,
    { insurerId: string | null; insurerName: string; guides: number; sessions: number; value: number }
  >();
  for (const r of scoped) {
    const k = r.insurerId ?? "none";
    const a = acc.get(k) ?? { insurerId: r.insurerId, insurerName: r.insurerName, guides: 0, sessions: 0, value: 0 };
    a.guides += 1;
    a.sessions += r.sessions;
    a.value += r.value ?? 0;
    acc.set(k, a);
  }

  return {
    guides: scoped.length,
    sessions: scoped.reduce((s, r) => s + r.sessions, 0),
    thisMonth,
    prevMonth,
    deltaPct: prevMonth > 0 ? Math.round(((thisMonth - prevMonth) / prevMonth) * 100) : null,
    value: sumValue(scoped),
    unpricedGuides: scoped.filter((r) => r.value == null).length,
    valueThisMonth,
    valuePrevMonth,
    valueDeltaPct: valuePrevMonth > 0 ? Math.round(((valueThisMonth - valuePrevMonth) / valuePrevMonth) * 100) : null,
    byInsurer: [...acc.values()].sort((a, b) => b.guides - a.guides),
  };
}

/** Valor faturado (billing_items) de um plano numa competência (YYYY-MM). */
export type FaturadoRow = { insurerId: string; month: string; amount: number };

export type FaturadoSummary = {
  value: number;
  valueThisMonth: number;
  valuePrevMonth: number;
  /** null quando o mês anterior não tem faturamento para comparar. */
  deltaPct: number | null;
};

export function summarizeFaturado(rows: FaturadoRow[], filter: GuiasFilter, now: Date): FaturadoSummary {
  const cur = monthKey(now);
  const prev = previousMonthKey(cur);
  const byPlan = filter.insurerId === "all" ? rows : rows.filter((r) => r.insurerId === filter.insurerId);
  const sum = (rs: FaturadoRow[]) => rs.reduce((s, r) => s + r.amount, 0);
  const valueThisMonth = sum(byPlan.filter((r) => r.month === cur));
  const valuePrevMonth = sum(byPlan.filter((r) => r.month === prev));
  return {
    value: filter.scope === "month" ? valueThisMonth : sum(byPlan),
    valueThisMonth,
    valuePrevMonth,
    deltaPct: valuePrevMonth > 0 ? Math.round(((valueThisMonth - valuePrevMonth) / valuePrevMonth) * 100) : null,
  };
}
