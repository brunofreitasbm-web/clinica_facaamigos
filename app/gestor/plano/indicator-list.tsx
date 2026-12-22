import type { ReactNode } from "react";
import { KpiComparisonLine } from "@/components/kpi-card";
import { STATUS_LABEL, type IndicatorRow, type IndicatorStatus } from "@/lib/plan-indicators/rules";
import { EntryField } from "./entry-field";

const STATUS_TAG: Record<IndicatorStatus, string> = {
  agir: "tag-negative",
  atencao: "tag-pending",
  informar: "tag-pending",
  indisponivel: "tag-neutral",
  acompanhar: "tag-neutral",
  ok: "tag-positive",
};

/** Uma linha por indicador: valor e comparação, meta, situação e, se o gatilho disparou, a ação. */
export function IndicatorList({ title, rows, month }: { title: string; rows: IndicatorRow[]; month: string }) {
  const typed = rows.some((r) => r.entry);
  const cols = typed
    ? "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,1.6fr)]"
    : "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,2fr)]";
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="m-0 text-base font-bold text-ink">{title}</h2>
      <ul className="m-0 list-none divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white p-0">
        {rows.map((r) => (
          <li key={r.key} className={`grid grid-cols-1 gap-x-6 gap-y-3 px-4 py-4 sm:grid-cols-2 sm:px-5 ${cols}`}>
            <div>
              <h3 className="m-0 text-sm font-bold text-ink">{r.name}</h3>
              {r.owner && <p className="m-0 mt-0.5 text-xs text-ink-soft">{r.owner}</p>}
            </div>
            {r.entry && (
              <EntryField
                key={`${r.entry.key}-${month}`}
                entryKey={r.entry.key}
                month={month}
                label={r.entry.label}
                unit={r.entry.unit}
                value={r.entry.value}
              />
            )}
            <div>
              <p className="tabular-figure m-0 text-lg font-extrabold leading-tight text-ink">
                {r.value ?? <span className="text-sm font-semibold text-ink-soft">Sem número ainda</span>}
              </p>
              {r.value !== null && <KpiComparisonLine comparison={r.comparison} className="mt-1" />}
            </div>
            <Labelled label="Meta">{r.target}</Labelled>
            <div className="flex flex-col items-start gap-1.5 sm:col-span-2 lg:col-span-1">
              <span className={`tag ${STATUS_TAG[r.status]}`}>{STATUS_LABEL[r.status]}</span>
              {r.reason && <p className="m-0 text-xs text-ink-soft">{r.reason}</p>}
              {r.action && (
                <p className="m-0 max-w-[65ch] text-sm text-ink">
                  <strong>O que fazer: </strong>
                  {r.action}
                </p>
              )}
              {r.details.length > 0 && (
                <details className="w-full text-xs text-ink-soft">
                  <summary className="inline-flex min-h-[44px] cursor-pointer items-center font-semibold text-accent underline underline-offset-2">
                    Ver detalhe
                  </summary>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {r.details.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="m-0 text-xs text-ink-soft">{label}</p>
      <p className="tabular-figure m-0 mt-0.5 text-sm font-semibold text-ink">{children}</p>
    </div>
  );
}
