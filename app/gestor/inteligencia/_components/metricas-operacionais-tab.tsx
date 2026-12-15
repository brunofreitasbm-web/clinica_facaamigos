"use client";

import type { DashboardMetrics } from "../operacional/data";
import type { OperacionalBaseline } from "../operacional/baseline";
import { KpiCard } from "@/components/kpi-card";
import { computeVariation } from "@/lib/kpi-variation";

function Bar({ widthPct, color }: { widthPct: number; color: string }) {
  return (
    <span style={{ display: "block", background: "var(--color-divider)", borderRadius: "var(--radius-sm)", height: 10 }}>
      <span
        style={{
          display: "block",
          height: "100%",
          width: `${Math.max(2, Math.min(100, widthPct))}%`,
          background: color,
          borderRadius: "var(--radius-sm)",
        }}
      />
    </span>
  );
}

export function MetricasOperacionaisTab({ metrics, baseline }: { metrics: DashboardMetrics; baseline: OperacionalBaseline }) {
  const maxStatus = Math.max(...metrics.statusBars.map((b) => b.count), 1);
  const maxDay = Math.max(...metrics.dailyVolume.map((d) => d.count), 1);
  const maxRoom = Math.max(...metrics.roomBars.map((r) => r.hours), 1);

  return (
    <div className="space-y-8">
      <section className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4">
        {/* Pacientes ativos e terapeutas em contrato são saldo de hoje: o banco não guarda o histórico. */}
        <KpiCard label="Autorização" value={metrics.patientStages.autorizacao} caption="aguardando autorização" comparison={computeVariation(null, null)} />
        <KpiCard label="Anamnese" value={metrics.patientStages.anamnese} caption="anamnese feita, em avaliação" comparison={computeVariation(null, null)} />
        <KpiCard label="Avaliação" value={metrics.patientStages.concluida} caption="concluída (devolutiva finalizada)" comparison={computeVariation(null, null)} />
        <KpiCard
          label="Equipe"
          value={metrics.therapistsUnderContract}
          caption="terapeutas em contrato vigente"
          comparison={computeVariation(null, null)}
        />
        <KpiCard
          label="Volume"
          value={metrics.sessionsThisMonth}
          caption="sessões realizadas no mês"
          comparison={computeVariation(metrics.sessionsThisMonth, baseline.sessionsThisMonth, { reference: "mesmos dias do mês anterior" })}
        />
        <KpiCard
          label="Salas"
          value={metrics.roomOccupancyPct != null ? `${metrics.roomOccupancyPct}%` : "—"}
          caption="ocupação (aprox. 8h úteis/sala/dia)"
          comparison={computeVariation(metrics.roomOccupancyPct, baseline.roomOccupancyPct, {
            mode: "abs",
            unit: " p.p.",
            reference: "mesmos dias do mês anterior",
          })}
        />
        <KpiCard
          label="Família"
          value={metrics.nps ?? "—"}
          caption={`NPS${metrics.nps == null ? " (sem respostas ainda)" : ""}`}
          comparison={computeVariation(metrics.nps, baseline.nps, { mode: "abs", unit: " pt", reference: "início do mês" })}
        />
      </section>

      <section className="grid grid-cols-1 gap-10 lg:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
          <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-4">
            Sessões por status · mês
          </h6>
          <div className="flex flex-col gap-3">
            {metrics.statusBars.length > 0 ? (
              metrics.statusBars.map((b) => (
                <div key={b.status} className="grid grid-cols-[140px_1fr_36px] items-center gap-3 text-sm">
                  <span className={`tag-status ${b.tagClass}`}>{b.label}</span>
                  <Bar widthPct={(b.count / maxStatus) * 100} color="var(--color-accent)" />
                  <span className="tabular-figure text-right">{b.count}</span>
                </div>
              ))
            ) : (
              <p className="text-sm text-ink-faint">Nenhuma sessão registrada neste mês.</p>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
          <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-4">
            Volume diário · última semana
          </h6>
          <div className="flex items-end gap-3" style={{ height: 160 }}>
            {metrics.dailyVolume.map((d) => (
              <div key={d.date} className="flex flex-1 flex-col items-center justify-end gap-2" style={{ height: "100%" }}>
                <span className="tabular-figure text-xs">{d.count}</span>
                <span
                  style={{
                    width: "100%",
                    height: `${Math.max(4, (d.count / maxDay) * 110)}px`,
                    background: d.isToday ? "var(--color-accent-2)" : "var(--color-accent)",
                    borderRadius: "var(--radius-sm)",
                  }}
                />
                <span className="text-xs text-ink-faint">{d.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-10 lg:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
          <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-4">
            Ocupação por sala · horas realizadas no mês
          </h6>
          <div className="flex flex-col gap-3">
            {metrics.roomBars.length > 0 ? (
              metrics.roomBars.map((r) => (
                <div key={r.label} className="grid grid-cols-[140px_1fr_60px] items-center gap-3 text-sm">
                  <span className="truncate">{r.label}</span>
                  <Bar widthPct={(r.hours / maxRoom) * 100} color="var(--color-accent)" />
                  <span className="tabular-figure text-right">{r.hours}h</span>
                </div>
              ))
            ) : (
              <p className="text-sm text-ink-faint">Nenhuma sala cadastrada.</p>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
          <h6 style={{ color: "var(--color-accent-2-600)" }} className="mb-4">
            SLA de evolução · em 24h (30 dias)
          </h6>
          <div className="flex flex-col gap-3">
            {metrics.slaBars.length > 0 ? (
              metrics.slaBars.map((t) => (
                <div key={t.label} className="grid grid-cols-[140px_1fr_50px] items-center gap-3 text-sm">
                  <span className="truncate">{t.label}</span>
                  <Bar widthPct={t.ratePct ?? 0} color="var(--color-accent-2)" />
                  <span className="tabular-figure text-right">{t.ratePct != null ? `${t.ratePct}%` : "—"}</span>
                </div>
              ))
            ) : (
              <p className="text-sm text-ink-faint">Nenhuma sessão realizada nos últimos 30 dias.</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
