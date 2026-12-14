import { KpiCard, KpiComparisonLine } from "@/components/kpi-card";
import { computeVariation } from "@/lib/kpi-variation";

export type ScoreDistribution = { score: number; count: number };

/** Base do mês anterior (regra 1): todo cartão abaixo se compara com ela. */
export type NpsPrevious = {
  avgScore: number | null;
  responseCount: number;
  monthlyAvgScore: number | null;
  combinedScore10: number | null;
  /** % de notas 4 e 5 entre as respostas CSAT do mês anterior. */
  satisfiedPct: number | null;
};

const REFERENCE = "mês anterior";

export function NpsMetricsCards({
  avgScore,
  responseCount,
  distribution,
  combinedScore10,
  combinedResponseCount,
  monthlyAvgScore,
  monthlyResponseCount,
  satisfiedPct,
  previous,
}: {
  avgScore: number | null;
  responseCount: number;
  distribution: ScoreDistribution[];
  combinedScore10?: number | null;
  combinedResponseCount?: number;
  monthlyAvgScore?: number | null;
  monthlyResponseCount?: number;
  satisfiedPct: number | null;
  previous: NpsPrevious;
}) {
  const totalCount = distribution.reduce((sum, d) => sum + d.count, 0);
  const maxCount = Math.max(1, ...distribution.map((d) => d.count));
  const hasData = totalCount > 0;

  return (
    <div className="flex flex-wrap gap-6">
      {combinedScore10 !== undefined && (
        <KpiCard
          className="min-w-[220px]"
          label="Satisfação geral (combinada, 0-10)"
          value={combinedScore10 ?? "—"}
          caption={`${combinedResponseCount ?? 0} respostas · WhatsApp + Avalie (família)`}
          comparison={computeVariation(combinedScore10, previous.combinedScore10, { reference: REFERENCE })}
        />
      )}

      <KpiCard
        className="min-w-[180px]"
        label="Satisfação via WhatsApp (nota 1 a 5)"
        value={avgScore ? `${avgScore} ★` : "—"}
        comparison={computeVariation(avgScore, previous.avgScore, { reference: REFERENCE })}
      />

      <KpiCard
        className="min-w-[180px]"
        label="Respostas via WhatsApp no mês"
        value={responseCount}
        comparison={computeVariation(responseCount, previous.responseCount, { reference: REFERENCE })}
      />

      {monthlyAvgScore !== undefined && (
        <KpiCard
          className="min-w-[180px]"
          label="NPS mensal (0-10)"
          value={monthlyAvgScore ?? "—"}
          caption={`${monthlyResponseCount ?? 0} respostas no mês`}
          comparison={computeVariation(monthlyAvgScore, previous.monthlyAvgScore, { reference: REFERENCE })}
        />
      )}

      <div className="card min-w-[320px] flex-1">
        <span className="card-kicker">Distribuição das notas (CSAT)</span>
        {!hasData ? (
          <div className="flex flex-col gap-2 pt-2">
            <div className="flex items-end gap-3 h-20 opacity-50">
              {[1, 2, 3, 4, 5].map((score) => (
                <div key={score} className="flex flex-1 flex-col items-center gap-1">
                  <div className="w-full h-8 rounded-t bg-neutral-200" />
                  <span className="text-xs font-semibold text-ink-faint">{score} ★</span>
                </div>
              ))}
            </div>
            <span className="text-xs text-ink-soft text-center">
              Ainda não há respostas neste mês. As notas das famílias aparecem aqui assim que chegarem.
            </span>
          </div>
        ) : (
          <div className="flex items-end gap-3 pt-2">
            {distribution.map((d) => (
              <div key={d.score} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-xs font-semibold text-ink-soft">{d.count}</span>
                <div
                  className="w-full rounded-t transition-all"
                  style={{
                    height: `${Math.max(6, (d.count / maxCount) * 80)}px`,
                    background:
                      d.score <= 2
                        ? "var(--color-status-negative)"
                        : d.score === 3
                        ? "var(--color-status-pending)"
                        : "var(--color-chart)",
                  }}
                />
                <span className="text-xs font-semibold text-ink-faint">{d.score} ★</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 pt-2 text-xs text-ink-soft">
          <span>
            Satisfeitos (notas 4 e 5): <strong className="text-ink">{satisfiedPct != null ? `${satisfiedPct}%` : "—"}</strong>
          </span>
          <KpiComparisonLine
            comparison={computeVariation(satisfiedPct, previous.satisfiedPct, { mode: "abs", unit: " p.p.", reference: REFERENCE })}
          />
        </div>
      </div>
    </div>
  );
}
