"use client";

import { useState, useMemo, Fragment } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { InteligenciaMetrics } from "../data";
import type { DashboardMetrics } from "../operacional/data";
import { formatMetricValue } from "@/lib/metric-catalog";
import { EmptyState } from "@/components/ui/empty-state";
import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { GuiasAutorizadasQuadro } from "./guias-autorizadas-quadro";
import { MetricasOperacionaisTab } from "./metricas-operacionais-tab";

function formatPlural(value: number, singular: string, plural: string) {
  return `${value} ${value === 1 ? singular : plural}`;
}

function formatDelta(current: number | null, previous: number | null, unit: string) {
  if (current == null || previous == null) return "sem base no período anterior";
  const diff = current - previous;
  return `${diff > 0 ? "▲" : diff < 0 ? "▼" : "="} ${Math.abs(diff)}${unit} vs. período anterior`;
}

type InteligenciaTab = "visao_geral" | "operacional" | "funil" | "equipe" | "salas" | "aniversariantes";

interface InteligenciaClientProps {
  initialMetrics: InteligenciaMetrics;
  operacionalMetrics: DashboardMetrics;
  clinicId: string;
  currentPeriodKey: string;
  initialTab?: InteligenciaTab;
}

export function InteligenciaClient({
  initialMetrics,
  operacionalMetrics,
  currentPeriodKey,
  initialTab = "visao_geral",
}: InteligenciaClientProps) {
  const router = useRouter();
  const [metrics] = useState<InteligenciaMetrics>(initialMetrics);
  const [activeTab, setActiveTab] = useState<InteligenciaTab>(initialTab);
  const [dateFilterOpen, setDateFilterOpen] = useState(false);
  const [activeCardMenu, setActiveCardMenu] = useState<number | null>(null);
  const [capacityPeriod, setCapacityPeriod] = useState<"manha" | "tarde" | "dia" | "semana" | "mes">("semana");

  // "Mês atual" = mês civil corrente em UTC, igual a currentMonthRange() no servidor.
  const monthRangeLabel = (() => {
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth();
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const mm = String(m + 1).padStart(2, "0");
    return `01/${mm} - ${String(last).padStart(2, "0")}/${mm} (Mês Atual)`;
  })();
  const PERIOD_LABELS: Record<string, string> = {
    month: monthRangeLabel,
    "30days": "Últimos 30 Dias",
    prev_month: "Mês Anterior",
  };

  const selectedPeriodLabel = PERIOD_LABELS[currentPeriodKey] || monthRangeLabel;

  const handleSelectPeriod = (periodKey: string) => {
    setDateFilterOpen(false);
    router.push(`/gestor/inteligencia?period=${periodKey}`);
  };

  const handleClearDateFilter = () => {
    router.push("/gestor/inteligencia?period=month");
  };

  const emptyStateAction =
    currentPeriodKey !== "month"
      ? { label: "Limpar filtro de data", onClick: handleClearDateFilter }
      : undefined;

  const handleExportCardData = (cardTitle: string, dataObj: unknown) => {
    setActiveCardMenu(null);
    const jsonStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(dataObj, null, 2));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", jsonStr);
    downloadAnchor.setAttribute("download", `${cardTitle.toLowerCase().replace(/\s+/g, "_")}_metricas.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const donutItems = metrics.statusDonut;
  const totalDonut = metrics.statusTotalCount || metrics.totalAppointments || 0;

  const slices = useMemo(() => {
    return donutItems.map((item, idx) => {
      const pct = totalDonut > 0 ? item.count / totalDonut : 0;
      const previousPctSum = donutItems
        .slice(0, idx)
        .reduce((sum, prev) => sum + (totalDonut > 0 ? prev.count / totalDonut : 0), 0);
      const startAngle = previousPctSum * 360;

      const radius = 40;
      const circumference = 2 * Math.PI * radius;
      const strokeDasharray = `${(pct * circumference).toFixed(2)} ${(circumference * (1 - pct)).toFixed(2)}`;
      const strokeDashoffset = -((startAngle / 360) * circumference).toFixed(2);

      return {
        ...item,
        strokeDasharray,
        strokeDashoffset,
      };
    });
  }, [donutItems, totalDonut]);

  return (
    <PageContainer className="bg-paper">
      <PageHeader
        hideTitle
        title="Visão Geral Operacional"
        actions={
        <div className="relative">
          <button /* ui-exempt: chip de filtro de período, não é ação primária */
            onClick={() => setDateFilterOpen(!dateFilterOpen)}
            className="flex items-center gap-2 rounded-full border border-dashed border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-ink-soft hover:border-neutral-400 hover:bg-neutral-100 shadow-xs"
          >
            <span className="text-ink-faint">+ Período</span>
            <span className="rounded bg-teal-100 px-2 py-0.5 font-semibold text-teal-800">
              {selectedPeriodLabel}
            </span>
            <span className="text-ink-faint hover:text-ink-soft">✕</span>
          </button>

          {dateFilterOpen && (
            <div className="absolute right-0 top-10 z-20 w-64 rounded-lg border border-neutral-200 bg-white p-2 shadow-xl">
              <p className="px-2 py-1 text-xs font-bold text-ink-faint uppercase">SELECIONE O PERÍODO</p>
              {[
                { label: monthRangeLabel, key: "month" },
                { label: "Últimos 30 Dias", key: "30days" },
                { label: "Mês Anterior", key: "prev_month" },
              ].map((item) => (
                <button
                  key={item.key}
                  onClick={() => handleSelectPeriod(item.key)}
                  className={`w-full text-left px-2 py-2 text-xs rounded transition-colors ${
                    currentPeriodKey === item.key
                      ? "bg-teal-100 font-bold text-teal-800"
                      : "text-ink-soft hover:bg-neutral-100"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
        }
      />

      <div className="mb-6 flex flex-wrap border-b border-neutral-200">
        <button
          onClick={() => setActiveTab("visao_geral")}
          className={`pb-3 px-4 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "visao_geral"
              ? "border-chart-strong text-teal-800"
              : "border-transparent text-ink-faint hover:text-ink-soft"
          }`}
        >
          Visão Geral
        </button>
        <button
          onClick={() => setActiveTab("operacional")}
          className={`pb-3 px-4 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "operacional"
              ? "border-chart-strong text-teal-800"
              : "border-transparent text-ink-faint hover:text-ink-soft"
          }`}
        >
          Métricas Operacionais
        </button>
        <button
          onClick={() => setActiveTab("funil")}
          className={`pb-3 px-4 text-sm font-semibold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === "funil"
              ? "border-chart-strong text-teal-800"
              : "border-transparent text-ink-faint hover:text-ink-soft"
          }`}
        >
          Funil
          {metrics.onboardingFunnel.pipelineNow.stuck3d > 0 && (
            <span className="rounded-full bg-status-negative-soft px-2 py-0.5 text-xs font-bold text-status-negative-text">
              {metrics.onboardingFunnel.pipelineNow.stuck3d}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("equipe")}
          className={`pb-3 px-4 text-sm font-semibold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === "equipe"
              ? "border-chart-strong text-teal-800"
              : "border-transparent text-ink-faint hover:text-ink-soft"
          }`}
        >
          Equipe
          {metrics.teamProductivity.rows.length > 0 && (
            <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-bold text-teal-800">
              {metrics.teamProductivity.rows.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("salas")}
          className={`pb-3 px-4 text-sm font-semibold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === "salas"
              ? "border-chart-strong text-teal-800"
              : "border-transparent text-ink-faint hover:text-ink-soft"
          }`}
        >
          Salas
          {metrics.roomRanking.length > 0 && (
            <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-bold text-teal-800">
              {metrics.roomRanking.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("aniversariantes")}
          className={`pb-3 px-4 text-sm font-semibold border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === "aniversariantes"
              ? "border-chart-strong text-teal-800"
              : "border-transparent text-ink-faint hover:text-ink-soft"
          }`}
        >
          Aniversariantes
          {metrics.aniversariantes.length > 0 && (
            <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-bold text-teal-800">
              {metrics.aniversariantes.length}
            </span>
          )}
        </button>
      </div>

      {activeTab === "visao_geral" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2 text-xs font-medium text-ink-soft">
                <span>📅 Total de Atendimentos</span>
                <button /* ui-exempt: gatilho de menu de ícone no card */
                  onClick={() => setActiveCardMenu(activeCardMenu === 1 ? null : 1)}
                  className="shrink-0 text-ink-faint hover:text-ink-soft"
                >
                  •••
                </button>
              </div>

              {activeCardMenu === 1 && (
                <div className="absolute right-3 top-9 z-10 w-44 rounded-md border border-neutral-200 bg-white py-1 shadow-md">
                  <button /* ui-exempt: item de menu suspenso */
                    onClick={() => handleExportCardData("Total de Atendimentos", { total: metrics.totalAppointments, growth: metrics.growthPct })}
                    className="w-full text-left px-3 py-1.5 text-xs text-ink-soft hover:bg-neutral-100"
                  >
                    Exportar Dados (JSON)
                  </button>
                </div>
              )}

              <div className="mt-3">
                <span className="text-3xl font-extrabold text-ink tabular-nums">
                  {metrics.totalAppointments.toLocaleString("pt-BR")}
                </span>
                <p className="mt-1 text-xs text-ink-soft">sessões com check-in no período</p>
                <p className="text-[11px] text-ink-faint">de {metrics.scheduledAppointments} agendadas</p>
              </div>
              {metrics.prevMonthAppointments < 5 ? (
                <div className="mt-3 text-xs text-ink-soft">
                  Base anterior pequena ({metrics.prevMonthAppointments}): variação % não confiável
                </div>
              ) : (
                <div
                  className={`mt-3 flex items-center gap-1.5 text-xs font-semibold ${
                    metrics.growthPct >= 0 ? "text-status-positive-text" : "text-status-negative-text"
                  }`}
                >
                  <span>
                    {metrics.growthPct >= 0 ? "↑" : "↓"} {Math.abs(metrics.growthPct)}%
                  </span>
                  <span className="font-normal text-ink-soft">vs. período anterior ({metrics.prevMonthAppointments})</span>
                </div>
              )}
            </div>

            <div className="relative rounded-xl border border-teal-300 bg-linear-to-br from-chart-soft/50 to-white p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2 text-xs font-medium text-ink-soft">
                <span className="flex items-center gap-1.5 font-bold text-teal-800">
                  <span className="text-sm">💬</span> Novos Pacientes via WhatsApp
                </span>
                <span className="rounded-full bg-status-positive-soft px-2 py-0.5 text-[10px] font-extrabold text-status-positive-text">
                  {metrics.whatsappStat.whatsappPct}% (Meta ≥ 70%)
                </span>
              </div>

              <div className="mt-3">
                <span className="text-3xl font-extrabold text-ink tabular-nums">
                  {metrics.whatsappStat.whatsappCount}
                </span>
                <p className="mt-1 text-xs text-ink-soft">
                  de {metrics.whatsappStat.totalFirstAppointments} novos pacientes (1º check-in) no período
                </p>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs font-semibold text-teal-800">
                <span>Entrada via bot WhatsApp</span>
                <span className={metrics.whatsappStat.whatsappPct >= 70 ? "text-status-positive-text font-bold" : "text-status-pending-text font-bold"}>
                  {metrics.whatsappStat.whatsappPct >= 70 ? "✓ No Alvo" : "⚠️ Requer Ajuste"}
                </span>
              </div>
            </div>

            <div className="relative rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2 text-xs font-medium text-ink-soft">
                <span>📈 Pacientes Novos por Semana</span>
                <span className="text-[10px] font-bold text-teal-800 bg-teal-100 px-1.5 py-0.5 rounded">
                  Entradas
                </span>
              </div>

              <div className="mt-3">
                <span className="text-3xl font-extrabold text-ink tabular-nums">
                  +{metrics.newPatientsWeekly.reduce((sum, w) => sum + w.newCount, 0)}
                </span>
                <p className="mt-1 text-xs text-ink-soft">novos pacientes (1º check-in) no período</p>
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px] text-ink-faint font-medium">
                <span>Média: {(metrics.newPatientsWeekly.reduce((sum, w) => sum + w.newCount, 0) / Math.max(1, metrics.newPatientsWeekly.length)).toFixed(1)} / sem</span>
                <span className="font-semibold text-status-positive-text">Meta: ≥ 3/sem</span>
              </div>
            </div>

            <div className="relative rounded-xl border border-status-negative bg-linear-to-br from-status-negative/40 to-white p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2 text-xs font-medium text-ink-soft">
                <span className="font-bold text-status-negative-text flex items-center gap-1">
                  <span>⚠️</span> Pacientes Evadidos
                </span>
                <span className="rounded-full bg-status-negative-soft px-2 py-0.5 text-[10px] font-extrabold text-status-negative-text">
                  {metrics.evadedPatientsStat.evadedRatePct}% (Meta &lt; 5%)
                </span>
              </div>

              <div className="mt-3">
                <span className="text-3xl font-extrabold text-ink tabular-nums">
                  {metrics.evadedPatientsStat.totalEvaded}
                </span>
                <p className="mt-1 text-xs text-ink-soft">pacientes inativos / desligados</p>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs font-semibold text-status-negative-text">
                <span>Acompanhamento pós-tratamento</span>
                <span className={metrics.evadedPatientsStat.evadedRatePct <= 5 ? "text-status-positive-text font-bold" : "text-status-negative-text font-bold"}>
                  {metrics.evadedPatientsStat.evadedRatePct <= 5 ? "✓ Saudável" : "⚠️ Taxa Alta"}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-soft mb-3">
                <div className="flex items-center gap-2">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-status-negative opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-status-negative"></span>
                  </span>
                  <span className="font-bold text-ink text-sm">Salas em Tempo Real</span>
                  <span className="text-[10px] text-ink-faint">(Top 8 salas em atendimento agora)</span>
                </div>
                <span className="text-[11px] font-semibold text-teal-800 bg-teal-100 px-2 py-0.5 rounded-full">
                  Ao vivo
                </span>
              </div>

              {metrics.liveRooms.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-1">
                  {metrics.liveRooms.map((room) => {
                    const statusBadge =
                      room.occupancyStatus === "lotada"
                        ? "bg-status-negative-soft text-status-negative-text border-status-negative"
                        : room.occupancyStatus === "movimentada"
                          ? "bg-status-pending-soft text-status-pending-text border-status-pending"
                          : "bg-status-positive-soft text-status-positive-text border-status-positive";

                    return (
                      <div
                        key={room.roomId}
                        className="flex items-center justify-between p-3 rounded-lg border border-neutral-100 bg-neutral-100/70 hover:bg-neutral-100 transition-all"
                      >
                        <div>
                          <p className="text-xs font-bold text-ink">{room.roomName}{room.isEvaluationRoom && <span className="ml-1.5 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-800">Avaliação</span>}</p>
                          <p className="text-[11px] text-ink-faint">Capacidade: {room.capacity} criança(s)</p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusBadge}`}>
                            {room.activePatientsCount} em atendimento
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 text-center text-ink-faint text-xs">
                  Sem sessões ativas no exato momento.
                </div>
              )}
            </div>

            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-soft mb-2">
                <span className="font-bold text-ink text-sm">⏰ Fluxo de Check-ins por Horário (08h às 18h)</span>
                <span className="text-xs font-bold text-status-pending-text bg-status-pending-soft px-2 py-0.5 rounded-full border border-status-pending">
                  🔥 Pico: {metrics.peakHourLabel}
                </span>
              </div>
              <p className="text-xs text-ink-faint mb-3">Concentração de chegadas de pacientes na recepção para as sessões</p>

              <div className="flex items-end justify-between gap-1 h-36 px-1 pt-2">
                {metrics.hourlyFlow.map((h) => {
                  const maxVal = Math.max(...metrics.hourlyFlow.map((i) => i.checkinCount), 1);
                  const barHeightPct = Math.max(10, Math.min(100, (h.checkinCount / maxVal) * 100));

                  return (
                    <div key={h.hour} className="flex flex-1 flex-col items-center justify-end gap-1 h-full">
                      <span className={`text-[10px] font-bold ${h.isPeak ? "text-status-pending-text scale-110" : "text-ink-soft"}`}>
                        {h.checkinCount}
                      </span>
                      <div
                        className={`w-full rounded-t transition-all ${
                          h.isPeak ? "bg-status-pending shadow-xs" : "bg-chart hover:bg-chart-strong"
                        }`}
                        style={{ height: `${barHeightPct}%` }}
                        title={`${h.label}: ${h.checkinCount} check-ins`}
                      />
                      <span className={`text-[10px] font-medium mt-1 ${h.isPeak ? "font-bold text-status-pending-text" : "text-ink-faint"}`}>
                        {h.label.split(":")[0]}h
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-neutral-200 bg-white p-3.5 sm:p-4 shadow-xs flex flex-col justify-between overflow-hidden">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="font-bold text-ink text-xs sm:text-sm whitespace-nowrap">🗓️ Mapa de Calor · Ocupação</span>
                    {metrics.weekHourHeatmap.idleWindows.length > 0 && (
                      <span
                        className="inline-flex items-center rounded-full bg-status-pending-soft px-2 py-0.5 text-[9px] font-semibold text-status-pending-text border border-status-pending/60 max-w-full truncate"
                        title={`Encaixes vagos: ${metrics.weekHourHeatmap.idleWindows.map((w) => w.label).join(", ")}`}
                      >
                        Encaixes:{" "}
                        {metrics.weekHourHeatmap.idleWindows.length <= 2
                          ? metrics.weekHourHeatmap.idleWindows.map((w) => w.label).join(", ")
                          : `${metrics.weekHourHeatmap.idleWindows.slice(0, 2).map((w) => w.label).join(", ")} +${metrics.weekHourHeatmap.idleWindows.length - 2}`}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[9px] sm:text-[10px] text-ink-faint font-medium">
                    <span className="flex items-center gap-0.5">
                      <span className="h-2 w-2 rounded-xs bg-teal-100 border border-teal-300" /> Baixo
                    </span>
                    <span className="flex items-center gap-0.5">
                      <span className="h-2 w-2 rounded-xs bg-chart-strong" /> Pico
                    </span>
                    <span className="flex items-center gap-0.5">
                      <span className="h-2 w-2 rounded-xs bg-status-pending-soft ring-1 ring-status-pending" /> Ocioso
                    </span>
                  </div>
                </div>

                <div className="w-full min-w-0">
                  <div
                    className="grid gap-0.5 sm:gap-1 w-full"
                    style={{ gridTemplateColumns: `24px repeat(${metrics.weekHourHeatmap.hours.length}, minmax(0,1fr))` }}
                  >
                    <div />
                    {metrics.weekHourHeatmap.hours.map((h) => (
                      <div key={h} className="text-center text-[8.5px] sm:text-[9px] font-semibold text-ink-faint truncate">
                        {h}h
                      </div>
                    ))}
                    {metrics.weekHourHeatmap.dayLabels.map((day) => (
                      <Fragment key={day.dow}>
                        <div className="flex items-center text-[9px] sm:text-[10px] font-semibold text-ink-soft truncate">
                          {day.label}
                        </div>
                        {metrics.weekHourHeatmap.cells
                          .filter((c) => c.dow === day.dow)
                          .map((cell) => (
                            <div
                              key={`${cell.dow}-${cell.hour}`}
                              title={`${day.label} ${String(cell.hour).padStart(2, "0")}h: ${cell.count} sessão(ões)`}
                              className={`h-4.5 sm:h-5 rounded-xs flex items-center justify-center text-[8.5px] sm:text-[9px] font-bold transition-all hover:scale-110 hover:z-10 cursor-pointer ${
                                cell.isIdle ? "ring-1 ring-status-pending bg-status-pending-soft/50" : ""
                              }`}
                              style={{
                                backgroundColor: cell.isIdle
                                  ? undefined
                                  : `rgba(6,82,100,${(0.1 + 0.82 * cell.intensity).toFixed(2)})`,
                                color: cell.intensity > 0.5 ? "var(--color-on-accent)" : "var(--color-chart-strong)",
                              }}
                            >
                              {cell.count > 0 ? cell.count : ""}
                            </div>
                          ))}
                      </Fragment>
                    ))}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[9px] sm:text-[10px] text-ink-faint">
                Cor mais forte = mais check-ins na recepção; borda âmbar = nenhum check-in no horário.
              </p>
            </div>

            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-soft mb-3">
                <span className="font-bold text-ink text-sm">🏥 Pacientes por Plano de Saúde</span>
                <span className="text-xs font-semibold text-ink-faint">Total: {metrics.pacientesAtivos}</span>
              </div>

              <div className="space-y-3 py-1">
                {metrics.patientsByInsurer.map((ins) => (
                  <div key={ins.insurerId} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      {ins.insurerId === "particular" ? (
                        <Link href="/supervisao/particulares" className="font-semibold text-teal-800 underline">
                          {ins.insurerName} · ver detalhes
                        </Link>
                      ) : (
                        <span className="font-semibold text-ink">{ins.insurerName}</span>
                      )}
                      <span className="font-bold text-ink-soft">{ins.patientCount} pacientes ({ins.percentage}%)</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100">
                      <div
                        className="h-full rounded-full bg-chart-strong"
                        style={{ width: `${Math.max(4, ins.percentage)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-ink-soft mb-3">
                <span className="font-bold text-ink text-sm">🪙 Plano de Saúde por Faturamento</span>
                <span
                  className={`text-xs font-semibold px-2 py-0.5 rounded ${
                    metrics.insurerConcentration.riskLevel === "alta"
                      ? "text-status-negative-text bg-status-negative-soft"
                      : metrics.insurerConcentration.riskLevel === "media"
                        ? "text-status-pending-text bg-status-pending-soft"
                        : "text-status-positive-text bg-status-positive-soft"
                  }`}
                >
                  Top 3 = {metrics.insurerConcentration.top3SharePct}%
                </span>
              </div>

              <div className="space-y-3 py-1">
                {metrics.revenueByInsurer.map((rev) => {
                  const conc = metrics.insurerConcentration.rows.find((r) => r.insurerId === rev.insurerId);
                  return (
                    <div key={rev.insurerId} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-ink">{rev.insurerName}</span>
                        <span className="font-bold text-status-positive-text tabular-nums">
                          R${rev.totalRevenue.toLocaleString("pt-BR", { minimumFractionDigits: 0 })} ({rev.percentage}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-100">
                        <div
                          className="h-full rounded-full bg-status-positive"
                          style={{ width: `${Math.max(4, rev.percentage)}%` }}
                        />
                      </div>
                      {conc?.ticketMedio != null && (
                        <p className="text-[11px] text-ink-faint">
                          ticket médio: R${conc.ticketMedio.toLocaleString("pt-BR", { minimumFractionDigits: 0 })}/sessão
                          {conc.glosado > 0 && ` · R$${conc.glosado.toLocaleString("pt-BR", { minimumFractionDigits: 0 })} em glosa`}
                        </p>
                      )}
                    </div>
                  );
                })}
                {metrics.revenueByInsurer.length === 0 && (
                  <p className="py-4 text-center text-xs text-ink-faint">Sem cobranças de plano de saúde no período.</p>
                )}
              </div>
              <p className="mt-3 text-[11px] text-ink-faint">
                Somente cobranças de plano de saúde; atendimento particular não é faturado por este módulo.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2 text-xs font-medium text-ink-soft">
                <span className="font-bold text-ink text-sm">Agenda por Status (inclui sem check-in)</span>
                <button /* ui-exempt: gatilho de menu decorativo */ className="shrink-0 text-ink-faint hover:text-ink-soft">•••</button>
              </div>

              <div className="mt-4 flex items-center justify-between gap-4">
                <div className="space-y-2 text-xs font-medium">
                  {donutItems.map((item) => (
                    <div key={item.status} className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                      <span className="text-ink-soft">{item.label}</span>
                      <span className="font-bold text-ink ml-auto">({item.count})</span>
                    </div>
                  ))}
                </div>

                <div className="relative flex items-center justify-center">
                  <svg width="120" height="120" viewBox="0 0 100 100" className="-rotate-90">
                    <circle cx="50" cy="50" r="40" fill="transparent" stroke="var(--color-paper-line)" strokeWidth="16" />
                    {slices.map((slice) => (
                      <circle
                        key={slice.status}
                        cx="50"
                        cy="50"
                        r="40"
                        fill="transparent"
                        stroke={slice.color}
                        strokeWidth="16"
                        strokeDasharray={slice.strokeDasharray}
                        strokeDashoffset={slice.strokeDashoffset}
                      />
                    ))}
                  </svg>
                  <div className="absolute flex flex-col items-center justify-center text-center">
                    <span className="text-base font-extrabold text-ink">
                      {totalDonut.toLocaleString("pt-BR")}
                    </span>
                    <span className="text-[10px] text-ink-soft font-medium">Total agendado</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2 text-xs font-medium text-ink-soft">
                <span className="font-bold text-ink text-sm">📅 Atendimento por Semana</span>
                <span className="text-xs text-ink-faint">{selectedPeriodLabel}</span>
              </div>

              <div className="mt-6 flex items-end justify-between gap-2 h-32 px-2">
                {metrics.weeklyVolume.map((w, idx) => {
                  const maxVal = Math.max(...metrics.weeklyVolume.map((item) => item.count), 1);
                  const barHeightPct = Math.max(15, Math.min(100, (w.count / maxVal) * 100));

                  return (
                    <div key={idx} className="flex flex-1 flex-col items-center justify-end gap-1 h-full">
                      <span className="text-[11px] font-bold text-ink-soft">{w.count}</span>
                      <div
                        className="w-full rounded-t bg-status-positive hover:bg-status-positive-text transition-all"
                        style={{ height: `${barHeightPct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 flex justify-between gap-1 text-[10px] font-medium text-ink-soft px-1 border-t border-neutral-100 pt-1">
                {metrics.weeklyVolume.map((w, idx) => (
                  <span key={idx} className="flex-1 truncate text-center" title={w.weekLabel}>
                    {w.weekLabel}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2 text-xs font-medium text-ink-soft">
                <span>Pacientes Ativos</span>
              </div>
              <div className="mt-3 text-center">
                <span className="text-3xl font-extrabold text-ink tabular-nums">
                  {metrics.pacientesAtivos}
                </span>
                <p className="text-xs text-ink-faint mt-1">Crianças que já fizeram check-in na recepção</p>
              </div>
            </div>

            <div className="rounded-xl border border-status-pending bg-status-pending-soft/40 p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2 text-xs font-medium text-ink-soft">
                <span className="font-bold text-status-pending-text">Leads (sem check-in)</span>
              </div>
              <div className="mt-3 text-center">
                <span className="text-3xl font-extrabold text-ink tabular-nums">{metrics.leads.total}</span>
                <p className="text-xs text-ink-soft mt-1">
                  {metrics.leads.scheduledNoCheckin} com agendamento · {metrics.leads.noSchedule} sem agendamento
                </p>
              </div>
              <div className="mt-3 text-center text-[11px] font-medium text-ink-soft">
                Novos cadastros no período: {metrics.leads.newInPeriod} (anterior: {metrics.leads.newInPrevPeriod})
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
              <div className="flex items-start justify-between gap-2 text-xs font-medium text-ink-soft">
                <span>Número de Terapeutas</span>
              </div>
              <div className="mt-3 text-center">
                <span className="text-3xl font-extrabold text-ink tabular-nums">
                  {metrics.equipeCount}
                </span>
                <p className="text-xs text-ink-faint mt-1">Profissionais ativos na equipe</p>
              </div>
            </div>

          </div>

          <section aria-labelledby="atendimento-automatico">
            <h3 id="atendimento-automatico" className="mb-3 text-sm font-bold text-ink">
              Atendimento automático
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
                <span className="text-xs font-medium text-ink-soft">Resolvidos só pelo robô</span>
                <div className="mt-3 text-center">
                  <span className="text-3xl font-extrabold text-ink tabular-nums">
                    {metrics.botAttendance.botPct != null ? `${metrics.botAttendance.botPct}%` : "—"}
                  </span>
                  <p className="mt-1 text-xs text-ink-soft">
                    {metrics.botAttendance.total > 0
                      ? `${metrics.botAttendance.botOnly} de ${formatPlural(metrics.botAttendance.total, "atendimento", "atendimentos")}`
                      : "sem atendimentos no período"}
                  </p>
                  <p className="mt-2 text-[11px] font-medium text-ink-soft">
                    {formatDelta(metrics.botAttendance.botPct, metrics.botAttendance.prevBotPct, " p.p.")}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
                <span className="text-xs font-medium text-ink-soft">1ª resposta da equipe</span>
                <div className="mt-3 text-center">
                  <span className="text-3xl font-extrabold text-ink tabular-nums">
                    {metrics.botAttendance.humanMedianMin != null ? `${metrics.botAttendance.humanMedianMin} min` : "—"}
                  </span>
                  <p className="mt-1 text-xs text-ink-soft">
                    {metrics.botAttendance.humanMedianMin != null ? (
                      <>
                        tempo útil típico · meta até {metrics.botAttendance.metaMin} min{" "}
                        {metrics.botAttendance.humanMedianMin <= metrics.botAttendance.metaMin ? (
                          <span className="font-bold text-status-positive-text">✓ no alvo</span>
                        ) : (
                          <span className="font-bold text-status-pending-text">⚠ acima</span>
                        )}
                      </>
                    ) : (
                      "sem respostas da equipe no período"
                    )}
                  </p>
                  <p className="mt-2 text-[11px] font-medium text-ink-soft">
                    {formatDelta(metrics.botAttendance.humanMedianMin, metrics.botAttendance.prevHumanMedianMin, " min")}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
                <span className="text-xs font-medium text-ink-soft">Tempo economizado com automações</span>
                <div className="mt-3 text-center">
                  <span className="text-3xl font-extrabold text-ink tabular-nums">
                    {formatPlural(metrics.horasEconomizadas, "hora", "horas")}
                  </span>
                  <p className="mt-1 text-xs text-ink-soft">estimativa de trabalho manual evitado</p>
                  <p className="mt-2 text-[11px] font-medium text-ink-soft">
                    {formatDelta(metrics.horasEconomizadas, metrics.horasEconomizadasPrev, " h")}
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {activeTab === "operacional" && <MetricasOperacionaisTab metrics={operacionalMetrics} />}

      {activeTab === "funil" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
            <h3 className="mb-1 text-base font-bold text-ink">Funil de Onboarding</h3>
            <p className="mb-4 text-xs text-ink-faint">
              Eventos ocorridos no período selecionado, em cada etapa do cadastro contínuo.
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {metrics.onboardingFunnel.stages.map((stage, idx) => {
                const first = metrics.onboardingFunnel.stages[0]?.count ?? 0;
                const widthPct = first > 0 ? Math.max(6, Math.round((stage.count / first) * 100)) : 0;
                return (
                  <div key={stage.key} className="rounded-lg border border-neutral-100 bg-neutral-100/70 p-4">
                    <p className="text-xs font-semibold text-ink-soft">{stage.label}</p>
                    <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">{stage.count}</p>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-neutral-200">
                      <div className="h-full rounded-full bg-chart-strong" style={{ width: `${widthPct}%` }} />
                    </div>
                    {idx > 0 && (
                      <p className="mt-2 text-[11px] text-ink-faint">
                        {stage.avgDaysFromPrev != null
                          ? `~${stage.avgDaysFromPrev} dia(s) desde a etapa anterior (${stage.samples} caso(s))`
                          : "sem dados suficientes no período"}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <GuiasAutorizadasQuadro rows={metrics.guiasAutorizadas} faturado={metrics.faturadoPorCompetencia} />

          <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
            <h3 className="mb-1 text-base font-bold text-ink">Pipeline agora</h3>
            <p className="mb-4 text-xs text-ink-faint">
              Situação atual, independente do período selecionado. Os dois primeiros são leads (nunca fizeram check-in);
              os demais são pacientes (já fizeram check-in).
            </p>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
              {[
                { label: "Leads sem agendamento", value: metrics.onboardingFunnel.pipelineNow.interessados },
                { label: "Leads agendados (aguardando 1º check-in)", value: metrics.onboardingFunnel.pipelineNow.awaitingEvaluation },
                { label: "Paciente avaliado sem guia", value: metrics.onboardingFunnel.pipelineNow.evaluatedNoGuide },
                { label: "Paciente com guia sem grade", value: metrics.onboardingFunnel.pipelineNow.authorizedNoGrid },
                { label: "Pacientes travados ≥ 3 dias", value: metrics.onboardingFunnel.pipelineNow.stuck3d, alert: true },
              ].map((tile) => (
                <div
                  key={tile.label}
                  className={`rounded-lg border p-3 text-center ${
                    tile.alert ? "border-status-negative bg-status-negative-soft" : "border-neutral-100 bg-neutral-100/70"
                  }`}
                >
                  <p className={`text-xl font-extrabold tabular-nums ${tile.alert ? "text-status-negative-text" : "text-ink"}`}>
                    {tile.value}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-ink-soft">{tile.label}</p>
                </div>
              ))}
            </div>
            {metrics.onboardingFunnel.pipelineNow.stuck3d > 0 && (
              <Link
                href="/recepcao/pacientes/pendencias"
                className="mt-4 inline-block text-xs font-semibold text-status-negative-text hover:underline"
              >
                Ver pacientes travados →
              </Link>
            )}
          </div>
        </div>
      )}

      {activeTab === "equipe" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-neutral-200 bg-white shadow-xs">
            <div className="flex items-center justify-between px-5 pt-5">
              <h3 className="text-base font-bold text-ink">Produtividade por Terapeuta</h3>
              <span className="text-xs text-ink-faint">{selectedPeriodLabel}</span>
            </div>
            {metrics.teamProductivity.rows.length > 0 ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-t border-neutral-200 text-left text-xs font-semibold uppercase text-ink-faint">
                      <th className="px-5 py-2">Terapeuta</th>
                      <th className="px-5 py-2 text-right">Realizadas</th>
                      <th className="px-5 py-2 text-right">Faltas</th>
                      <th className="px-5 py-2 text-right">Cancel. &lt;24h</th>
                      <th className="px-5 py-2">Utilização</th>
                      <th className="px-5 py-2">Evolução 24h</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.teamProductivity.rows.map((row) => (
                      <tr key={row.therapistId} className="border-t border-neutral-100 hover:bg-neutral-100">
                        <td className="px-5 py-3 font-semibold text-ink">{row.name}</td>
                        <td className="px-5 py-3 text-right tabular-nums font-bold text-ink">{row.realized}</td>
                        <td className="px-5 py-3 text-right tabular-nums text-ink-soft">{row.noShows}</td>
                        <td className="px-5 py-3 text-right tabular-nums text-ink-soft">
                          {row.therapistCancelRatePct != null ? `${row.therapistCancelRatePct}%` : "—"}
                        </td>
                        <td className="px-5 py-3">
                          {row.utilizationPct != null ? (
                            <div className="flex items-center gap-2">
                              <div className="h-2 w-20 overflow-hidden rounded-full bg-neutral-100">
                                <div
                                  className={`h-full rounded-full ${
                                    row.utilizationPct >= 85
                                      ? "bg-status-positive"
                                      : row.utilizationPct >= 60
                                        ? "bg-status-pending"
                                        : "bg-status-negative"
                                  }`}
                                  style={{ width: `${Math.min(100, Math.max(4, row.utilizationPct))}%` }}
                                />
                              </div>
                              <span className="text-xs font-semibold text-ink-soft tabular-nums">{row.utilizationPct}%</span>
                            </div>
                          ) : (
                            <span className="text-xs text-ink-faint">sem disponibilidade cadastrada</span>
                          )}
                        </td>
                        <td className="px-5 py-3">
                          {row.note24hRatePct != null ? (
                            <div className="flex items-center gap-2">
                              <div className="h-2 w-20 overflow-hidden rounded-full bg-neutral-100">
                                <div
                                  className={`h-full rounded-full ${row.note24hRatePct >= 98 ? "bg-status-positive" : "bg-status-negative"}`}
                                  style={{ width: `${Math.min(100, Math.max(4, row.note24hRatePct))}%` }}
                                />
                              </div>
                              <span className="text-xs font-semibold text-ink-soft tabular-nums">{row.note24hRatePct}%</span>
                            </div>
                          ) : (
                            <span className="text-xs text-ink-faint">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="px-5 pb-5">
                <EmptyState
                  title="Sem sessões no período"
                  description="Nenhuma sessão de terapeuta encontrada para calcular produtividade."
                  action={emptyStateAction}
                />
              </div>
            )}
            <p className="px-5 py-4 text-[11px] text-ink-faint">
              Utilização = horas realizadas ÷ disponibilidade cadastrada (Supervisão → Disponibilidade); mesma regra da métrica de PLR &ldquo;Utilização da disponibilidade dos terapeutas&rdquo;. Cancelamento &lt;24h conta apenas cancelamentos pelo terapeuta com menos de 24h de antecedência.
            </p>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
            <h3 className="mb-1 text-base font-bold text-ink">Metas PLR vs. Realizado (últimos 6 meses)</h3>
            <p className="mb-4 text-xs text-ink-faint">
              Fechamentos mensais oficiais comparados à meta cadastrada em cada cargo.
            </p>
            {metrics.plrTrend.rows.length > 0 ? (
              <div className="space-y-4">
                {metrics.plrTrend.rows.map((row) => (
                  <div key={`${row.role}-${row.metricKey}`} className="rounded-lg border border-neutral-100 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold text-ink">{row.metricLabel}</span>
                        <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-semibold text-ink-faint">
                          {row.role}
                        </span>
                      </div>
                      <span className="text-[11px] text-ink-faint">
                        meta: {row.direction === "max" ? "≤" : "≥"} {row.targetValue}
                        {row.unit === "pct" ? "%" : row.unit === "dias" ? " dias" : row.unit === "min" ? " min" : ""}
                      </span>
                    </div>
                    <div className="mt-2 flex items-end gap-2">
                      {row.points.map((p) => {
                        const maxVal = Math.max(...row.points.map((pt) => pt.value ?? 0), 0.0001);
                        const heightPct = p.value != null ? Math.max(8, (p.value / maxVal) * 100) : 0;
                        return (
                          <div key={p.periodStart} className="flex flex-1 flex-col items-center gap-1">
                            <div className="flex h-14 w-full items-end">
                              {p.value != null ? (
                                <div
                                  className={`w-full rounded-t ${p.met ? "bg-status-positive" : "bg-status-negative"}`}
                                  style={{ height: `${heightPct}%` }}
                                  title={`${p.periodLabel}: ${formatMetricValue(p.value, row.unit)}`}
                                />
                              ) : (
                                <div className="h-1 w-full self-end border-t border-dashed border-neutral-300" />
                              )}
                            </div>
                            <span className="text-[10px] text-ink-faint">{p.periodLabel}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                title="Sem metas cadastradas ou sem fechamento mensal ainda"
                description="Cadastre metas em /gestor/metas — a primeira linha aparece após o fechamento mensal (dia 1)."
              />
            )}
          </div>
        </div>
      )}

      {activeTab === "salas" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-teal-300 bg-teal-100/40 p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold tracking-wider text-chart uppercase">Indicador em Destaque</span>
                <h3 className="text-base font-bold text-ink">Capacidade Operacional da Clínica</h3>
                <p className="text-xs text-ink-soft">Ocupação combinada de todas as salas (inclui Sala de Avaliação)</p>
              </div>
              <div className="flex rounded-full border border-teal-300 bg-white p-1 text-xs font-semibold">
                {metrics.clinicCapacity.map((item) => (
                  <button
                    key={item.key}
                    onClick={() => setCapacityPeriod(item.key)}
                    className={`rounded-full px-3 py-1.5 transition-colors ${
                      capacityPeriod === item.key
                        ? "bg-chart-strong text-white"
                        : "text-ink-soft hover:bg-teal-100"
                    }`}
                  >
                    {item.key === "manha" && "Manhã"}
                    {item.key === "tarde" && "Tarde"}
                    {item.key === "dia" && "Dia"}
                    {item.key === "semana" && "Semana"}
                    {item.key === "mes" && "Mês"}
                  </button>
                ))}
              </div>
            </div>

            {(() => {
              const selected = metrics.clinicCapacity.find((c) => c.key === capacityPeriod);
              if (!selected) return null;
              const barColor =
                selected.occupancyPct >= 80
                  ? "bg-status-negative"
                  : selected.occupancyPct >= 60
                    ? "bg-status-pending"
                    : "bg-status-positive";
              return (
                <div className="mt-5 flex flex-wrap items-end gap-6">
                  <span className="text-5xl font-extrabold text-ink tabular-nums">
                    {selected.occupancyPct}%
                  </span>
                  <div className="flex-1 min-w-[200px]">
                    <p className="text-xs text-ink-soft">{selected.label}</p>
                    <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-white">
                      <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.max(2, selected.occupancyPct)}%` }} />
                    </div>
                    <p className="mt-2 text-xs text-ink-soft">
                      {selected.bookedHours}h ocupadas de {selected.availableHours}h disponíveis · {selected.roomsConsidered}{" "}
                      {selected.roomsConsidered === 1 ? "sala" : "salas"}
                    </p>
                  </div>
                </div>
              );
            })()}
          </div>

          {metrics.roomCapacityAlerts.length > 0 && (
            <div className="rounded-xl border border-status-negative bg-status-negative-soft p-5 shadow-xs">
              <div className="flex items-center gap-2">
                <span className="text-lg">⚠️</span>
                <h3 className="text-sm font-bold text-status-negative-text">
                  Alerta de Capacidade — {metrics.roomCapacityAlerts.length}{" "}
                  {metrics.roomCapacityAlerts.length === 1 ? "sala" : "salas"} próxima(s) do limite
                </h3>
              </div>
              <div className="mt-3 space-y-2">
                {metrics.roomCapacityAlerts.map((alert) => (
                  <div
                    key={`${alert.roomId}-${alert.shift}`}
                    className="flex items-start justify-between gap-3 rounded-lg border border-status-negative bg-white p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-ink">
                        {alert.roomName} · {alert.shiftLabel}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-soft">{alert.description}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-status-negative-soft px-2.5 py-1 text-xs font-bold text-status-negative-text">
                      {alert.occupancyPct}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
              <span className="text-xs font-medium text-ink-soft">🏆 Sala mais utilizada</span>
              <div className="mt-3">
                <span className="text-xl font-extrabold text-ink">
                  {metrics.roomRanking[0]?.roomName ?? "—"}
                </span>
                <p className="mt-1 text-xs text-ink-soft">
                  {metrics.roomRanking[0]
                    ? `${metrics.roomRanking[0].bookedHours}h ocupadas no período`
                    : "Sem dados no período"}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
              <span className="text-xs font-medium text-ink-soft">⏱️ Horas totais em atendimento</span>
              <div className="mt-3">
                <span className="text-xl font-extrabold text-ink tabular-nums">
                  {metrics.roomRanking.reduce((sum, r) => sum + r.bookedHours, 0).toFixed(1)}h
                </span>
                <p className="mt-1 text-xs text-ink-soft">soma das horas das sessões com check-in, por sala</p>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-xs">
              <span className="text-xs font-medium text-ink-soft">📊 Ocupação média das salas</span>
              <div className="mt-3">
                <span className="text-xl font-extrabold text-ink tabular-nums">
                  {metrics.roomsAvgOccupancyPct}%
                </span>
                <p className="mt-1 text-xs text-ink-soft">estimativa em horário comercial (08h–18h)</p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-white shadow-xs">
            <div className="flex items-center justify-between px-5 pt-5">
              <h3 className="text-base font-bold text-ink">Ranking de Salas por Ocupação & Atendimentos</h3>
              <span className="text-xs text-ink-faint">{selectedPeriodLabel}</span>
            </div>

            {metrics.roomRanking.length > 0 ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-t border-neutral-200 text-left text-xs font-semibold uppercase text-ink-faint">
                      <th className="px-5 py-2">#</th>
                      <th className="px-5 py-2">Sala</th>
                      <th className="px-5 py-2 text-right">Atendimentos</th>
                      <th className="px-5 py-2 text-right">Horas Ocupadas</th>
                      <th className="px-5 py-2">Taxa de Ocupação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.roomRanking.map((room, idx) => {
                      const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : null;
                      const barColor =
                        room.occupancyPct >= 70
                          ? "bg-status-positive"
                          : room.occupancyPct >= 40
                            ? "bg-status-pending"
                            : "bg-status-negative";

                      return (
                        <tr key={room.roomId} className="border-t border-neutral-100 hover:bg-neutral-100">
                          <td className="px-5 py-3 font-semibold text-ink-faint">{medal ?? idx + 1}</td>
                          <td className="px-5 py-3">
                            <span className="font-semibold text-ink">{room.roomName}</span>{room.isEvaluationRoom && <span className="ml-2 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-800">Avaliação</span>}
                            <p className="text-xs text-ink-faint">capacidade {room.capacity} criança(s)</p>
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums text-ink font-bold">
                            {room.appointmentsCount}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums text-ink-soft font-semibold">
                            {room.bookedHours}h
                          </td>
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-2">
                              <div className="h-2 w-24 overflow-hidden rounded-full bg-neutral-100">
                                <div
                                  className={`h-full rounded-full ${barColor}`}
                                  style={{ width: `${Math.max(4, room.occupancyPct)}%` }}
                                />
                              </div>
                              <span className="text-xs font-semibold text-ink-soft tabular-nums">
                                {room.occupancyPct}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="px-5 pb-5">
                <EmptyState
                  title="Nenhuma sala cadastrada ou sem movimento"
                  description={`Não há salas com atendimentos no período de ${selectedPeriodLabel}.`}
                  action={emptyStateAction}
                />
              </div>
            )}
            <p className="px-5 py-4 text-[11px] text-ink-faint">
              Taxa de ocupação estimada sobre horário comercial de 08h–18h (10h/dia útil). A Sala de Avaliação atende 1 paciente por vez e é identificada com a etiqueta "Avaliação".
            </p>
          </div>
        </div>
      )}

      {activeTab === "aniversariantes" && (
        <div className="rounded-xl border border-neutral-200 bg-white p-6 shadow-xs">
          <h3 className="mb-4 text-base font-bold text-ink">Aniversariantes do Mês</h3>
          {metrics.aniversariantes.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {metrics.aniversariantes.map((aniv) => (
                <div
                  key={aniv.id}
                  className="flex items-center justify-between rounded-lg border border-neutral-100 bg-neutral-100 p-4 transition-all hover:bg-teal-100/50 hover:border-teal-300"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-chart-strong font-bold text-white shadow-xs">
                      {aniv.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-ink">{aniv.name}</h4>
                      <p className="text-xs text-ink-faint">
                        {aniv.type === "paciente" ? "Paciente" : "Equipe"}{" "}
                        {aniv.age ? `• ${aniv.age} anos` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="rounded-md bg-white border border-neutral-200 px-2 py-1 text-xs font-bold text-teal-800 shadow-2xs">
                      🎂 {aniv.formattedDate}
                    </span>
                    <Link
                      href="/recepcao/atendimento"
                      title="Contato com a família é feito pela Central de Atendimento"
                      className="text-[11px] font-semibold text-status-positive-text hover:underline"
                    >
                      Enviar Parabéns 💬
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-12 text-center text-ink-faint">
              <p className="text-lg">🎂 Sem aniversariantes cadastrados neste mês.</p>
            </div>
          )}
        </div>
      )}
    </PageContainer>
  );
}
