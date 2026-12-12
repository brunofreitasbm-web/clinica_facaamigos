"use client";

import { useMemo, useState } from "react";
import { summarizeFaturado, summarizeGuias, type FaturadoRow, type GuiaAutorizadaRow, type GuiasFilter } from "@/lib/bi-guias-autorizadas";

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
  const faturadoDelta =
    f.deltaPct == null
      ? "sem faturamento no mês anterior para comparar"
      : `${f.deltaPct > 0 ? "▲" : f.deltaPct < 0 ? "▼" : "="} ${Math.abs(f.deltaPct)}% vs. mês anterior`;

  const maxGuides = Math.max(...s.byInsurer.map((r) => r.guides), 1);
  const delta =
    s.deltaPct == null
      ? "sem guias no mês anterior para comparar"
      : `${s.deltaPct > 0 ? "▲" : s.deltaPct < 0 ? "▼" : "="} ${Math.abs(s.deltaPct)}% vs. mês anterior`;

  const valueDelta =
    s.valueDeltaPct == null
      ? "sem valor no mês anterior para comparar"
      : `${s.valueDeltaPct > 0 ? "▲" : s.valueDeltaPct < 0 ? "▼" : "="} ${Math.abs(s.valueDeltaPct)}% vs. mês anterior`;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-base font-bold text-slate-900">Guias autorizadas</h3>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-lg border border-slate-200 text-xs font-semibold">
            {(["month", "total"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setScope(k)}
                className={`px-3 py-1.5 ${scope === k ? "bg-indigo-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
              >
                {k === "month" ? "Mês atual" : "Total"}
              </button>
            ))}
          </div>
          <select
            value={insurerId}
            onChange={(e) => setInsurerId(e.target.value)}
            aria-label="Filtrar por plano"
            className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700"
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
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-4">
          <p className="text-xs font-semibold text-slate-600">Guias</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">{s.guides}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {scope === "month" ? delta : `${s.thisMonth} neste mês · ${delta}`}
          </p>
        </div>
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-4">
          <p className="text-xs font-semibold text-slate-600">Sessões autorizadas</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">{s.sessions}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {s.guides > 0 ? `média de ${Math.round((s.sessions / s.guides) * 10) / 10} por guia` : "sem guias no filtro"}
          </p>
        </div>
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-4">
          <p className="text-xs font-semibold text-slate-600">Valor autorizado</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">{brl(s.value)}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {scope === "month" ? valueDelta : `${brl(s.valueThisMonth)} neste mês · ${valueDelta}`}
          </p>
          {s.unpricedGuides > 0 && (
            <p className="mt-1 text-[11px] font-semibold text-amber-700">
              {s.unpricedGuides} {s.unpricedGuides === 1 ? "guia sem" : "guias sem"} preço na tabela, fora da soma
            </p>
          )}
        </div>
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-4">
          <p className="text-xs font-semibold text-slate-600">Valor faturado</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">{brl(f.value)}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {scope === "month" ? faturadoDelta : `${brl(f.valueThisMonth)} neste mês · ${faturadoDelta}`}
          </p>
        </div>
      </div>

      {insurerId === "all" && s.byInsurer.length > 0 && (
        <ul className="mt-4 space-y-2">
          {s.byInsurer.map((r) => (
            <li key={r.insurerId ?? "none"} className="grid grid-cols-[minmax(0,1fr)_2fr_auto] items-center gap-3 text-xs">
              <span className="truncate font-medium text-slate-700">{r.insurerName}</span>
              <span className="h-2 overflow-hidden rounded-full bg-slate-200">
                <span
                  className="block h-full rounded-full bg-indigo-600"
                  style={{ width: `${Math.max(4, Math.round((r.guides / maxGuides) * 100))}%` }}
                />
              </span>
              <span className="tabular-nums text-slate-600">
                {r.guides} {r.guides === 1 ? "guia" : "guias"} · {r.sessions} sessões · {brl(r.value)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {s.guides === 0 && (
        <p className="mt-4 text-xs text-slate-500">
          Nenhuma guia autorizada neste filtro. Troque para “Total” para ver todo o histórico.
        </p>
      )}
    </div>
  );
}
