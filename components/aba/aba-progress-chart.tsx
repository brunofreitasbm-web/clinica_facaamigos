"use client";

interface GraphDataItem {
  date: string;
  sessionTitle: string;
  independentPct: number;
  promptPct: number;
  incorrectPct: number;
  totalTrials: number;
}

interface ABAProgressChartProps {
  chartData: GraphDataItem[];
  patientName?: string;
}

export function ABAProgressChart({ chartData, patientName = "Paciente" }: ABAProgressChartProps) {
  if (!chartData || chartData.length === 0) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
        <span className="text-3xl block mb-2">📊</span>
        <h4 className="font-bold text-ink">Sem dados de tentativas registrados</h4>
        <p className="mt-1 text-xs text-ink-faint">
          À medida que as tentativas DTT/NET forem salvas nas sessões do paciente, o gráfico de evolução gerará a curva de aprendizagem automatizada.
        </p>
      </div>
    );
  }

  const latestSession = chartData[chartData.length - 1];
  const avgIndependent = Math.round(
    chartData.reduce((acc, curr) => acc + curr.independentPct, 0) / chartData.length
  );

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-100 pb-3">
        <div>
          <span className="inline-flex items-center gap-1 rounded-full bg-status-positive-soft px-2.5 py-0.5 text-xs font-semibold text-status-positive-text">
            📈 Métricas Clínicas ABA
          </span>
          <h3 className="text-base font-bold text-ink mt-1">
            Curva de Aquisição de Habilidades — {patientName}
          </h3>
        </div>

        <div className="flex items-center gap-4 text-xs font-semibold">
          <div className="text-right">
            <span className="text-ink-soft block">Média Independente</span>
            <span className="text-status-positive-text font-black text-sm">
              {avgIndependent}%
            </span>
          </div>
          <div className="text-right border-l border-neutral-200 pl-4">
            <span className="text-ink-soft block">Última Sessão</span>
            <span className="text-ink font-black text-sm">
              {latestSession.independentPct}%
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-3 pt-1">
        <div className="flex justify-between items-center text-xs text-ink-faint font-medium">
          <span>Sessões Anteriores</span>
          <span className="flex items-center gap-1 text-status-positive-text font-bold">
            🏆 Meta de Mestria: ≥ 80% Independente
          </span>
        </div>

        <div className="space-y-2">
          {chartData.map((item, idx) => (
            <div key={idx} className="space-y-1">
              <div className="flex justify-between text-xs font-semibold text-ink-soft">
                <span>{item.sessionTitle}</span>
                <span>
                  {item.independentPct}% ind. ({item.totalTrials} tent.)
                </span>
              </div>
              <div className="h-4 w-full overflow-hidden rounded-full bg-neutral-100 flex">
                <div
                  style={{ width: `${item.independentPct}%` }}
                  className="bg-status-positive h-full transition-all duration-500"
                  title={`Independente: ${item.independentPct}%`}
                />
                <div
                  style={{ width: `${item.promptPct}%` }}
                  className="bg-status-pending h-full transition-all duration-500"
                  title={`Com Ajuda: ${item.promptPct}%`}
                />
                <div
                  style={{ width: `${item.incorrectPct}%` }}
                  className="bg-status-negative h-full transition-all duration-500"
                  title={`Incorreto: ${item.incorrectPct}%`}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-4 text-xs font-medium text-ink-soft pt-3 border-t border-neutral-100">
          <div className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-status-positive" />
            <span>Independente (Acerto)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-status-pending" />
            <span>Com Ajuda / Dica</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-status-negative" />
            <span>Incorreto / Erro</span>
          </div>
        </div>
      </div>
    </div>
  );
}
