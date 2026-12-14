"use client";

import { useMemo, useState } from "react";
import { monthKey, previousMonthKey, summarizeFaturado, summarizeGuias, type FaturadoRow, type GuiaAutorizadaRow, type GuiasFilter } from "@/lib/bi-guias-autorizadas";
import { KpiComparisonLine } from "@/components/kpi-card";
import { computeVariation } from "@/lib/kpi-variation";

const MES = { reference: "mês anterior" } as const;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function GuiasAutorizadasQuadro({ rows, faturado }: { rows: GuiaAutorizadaRow[]; faturado: FaturadoRow[] }) {
  const [scope, setScope] = useState<GuiasFilter["scope"]>("month");
  const [insurerId, setInsurerId] = useState<string>("all");

  const plans = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows) m.set(r.insurerId ?? "none", r.insurerName);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  }, [rows]);

  const s = useMemo(() => summarizeGuias(rows, { scope, insurerId }, new Date()), [rows, scope, insurerId]);

  const f = useMemo(() => summarizeFaturado(faturado, { scope, insurerId }, new Date()), [faturado, scope, insurerId]);
  const guidesVar = computeVariation(s.thisMonth, s.prevMonth, MES);
  const valueVar = computeVariation(s.valueThisMonth, s.valuePrevMonth, MES);
  const faturadoVar = computeVariation(f.valueThisMonth, f.valuePrevMonth, MES);

  // Sessões autorizadas no mês × no mês anterior, no mesmo filtro de plano.
  const sessionsVar = useMemo(() => {
    const cur = monthKey(new Date());
    const prev = previousMonthKey(cur);
    const byPlan = insurerId === "all" ? rows : rows.filter((r) => (r.insurerId ?? "none") === insurerId);
    const sum = (month: string) => byPlan.filter((r) => r.month === month).reduce((acc, r) => acc + r.sessions, 0);
    return computeVariation(sum(cur), sum(prev), MES);
  }, [rows, insurerId]);

  const maxGuides = Math.max(...s.byInsurer.map((r) => r.guides), 1);

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-base font-bold text-ink">Guias autorizadas</h3>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-lg border border-neutral-200 text-xs font-semibold">
            {(["month", "total"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setScope(k)}
                className={`px-3 py-1.5 ${scope === k ? "bg-chart-strong text-white" : "bg-white text-ink-soft hover:bg-neutral-100"}`}
              >
                {k === "month" ? "Mês atual" : "Total"}
              </button>
            ))}
          </div>
          <select
            value={insurerId}
            onChange={(e) => setInsurerId(e.target.value)}
            aria-label="Filtrar por plano"
            className="input w-auto"
          >
            <option value="all">Todos os planos</option>
            {plans.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-neutral-100 bg-neutral-100/70 p-4">
          <p className="text-xs font-semibold text-ink-soft">Guias</p>
          <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">{s.guides}</p>
          {scope === "total" && <p className="mt-1 text-[11px] text-ink-faint">{s.thisMonth} neste mês</p>}
          <KpiComparisonLine className="mt-1" comparison={guidesVar} />
        </div>
        <div className="rounded-lg border border-neutral-100 bg-neutral-100/70 p-4">
          <p className="text-xs font-semibold text-ink-soft">Sessões autorizadas</p>
          <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">{s.sessions}</p>
          <p className="mt-1 text-[11px] text-ink-faint">
            {s.guides > 0 ? `média de ${Math.round((s.sessions / s.guides) * 10) / 10} por guia` : "sem guias no filtro"}
          </p>
          <KpiComparisonLine className="mt-1" comparison={sessionsVar} />
        </div>
        <div className="rounded-lg border border-neutral-100 bg-neutral-100/70 p-4">
          <p className="text-xs font-semibold text-ink-soft">Valor autorizado</p>
          <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">{brl(s.value)}</p>
          {scope === "total" && <p className="mt-1 text-[11px] text-ink-faint">{brl(s.valueThisMonth)} neste mês</p>}
          <KpiComparisonLine className="mt-1" comparison={valueVar} />
          {s.unpricedGuides > 0 && (
            <p className="mt-1 text-[11px] font-semibold text-status-pending-text">
              {s.unpricedGuides} {s.unpricedGuides === 1 ? "guia sem" : "guias sem"} preço na tabela, fora da soma
            </p>
          )}
        </div>
        <div className="rounded-lg border border-neutral-100 bg-neutral-100/70 p-4">
          <p className="text-xs font-semibold text-ink-soft">Valor faturado</p>
          <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">{brl(f.value)}</p>
          {scope === "total" && <p className="mt-1 text-[11px] text-ink-faint">{brl(f.valueThisMonth)} neste mês</p>}
          <KpiComparisonLine className="mt-1" comparison={faturadoVar} />
        </div>
      </div>

      {insurerId === "all" && s.byInsurer.length > 0 && (
        <ul className="mt-4 space-y-2">
          {s.byInsurer.map((r) => (
            <li key={r.insurerId ?? "none"} className="grid grid-cols-[minmax(0,1fr)_2fr_auto] items-center gap-3 text-xs">
              <span className="truncate font-medium text-ink-soft">{r.insurerName}</span>
              <span className="h-2 overflow-hidden rounded-full bg-neutral-200">
                <span
                  className="block h-full rounded-full bg-chart-strong"
                  style={{ width: `${Math.max(4, Math.round((r.guides / maxGuides) * 100))}%` }}
                />
              </span>
              <span className="tabular-nums text-ink-soft">
                {r.guides} {r.guides === 1 ? "guia" : "guias"} · {r.sessions} sessões · {brl(r.value)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {s.guides === 0 && (
        <p className="mt-4 text-xs text-ink-faint">
          Nenhuma guia autorizada neste filtro. Troque para “Total” para ver todo o histórico.
        </p>
      )}
    </div>
  );
}
