import type { Comparativo } from "@/lib/asaas/painel-pure";

const TOM: Record<Comparativo["tom"], string> = {
  bom: "var(--color-status-positive-text)",
  ruim: "var(--color-status-negative-text)",
  neutro: "var(--color-ink-soft)",
};

/** KPI único das telas de Particulares: rótulo, número e a linha de comparativo (regra 1 do AGENTS.md). */
export function Kpi({ label, value, compare, tom = "neutro", cmp }: { label: string; value: string; compare?: string; tom?: Comparativo["tom"]; cmp?: Comparativo }) {
  const linha = cmp ?? { texto: compare ?? "", tom };
  return (
    <div className="card">
      <p className="text-xs font-semibold text-ink-faint">{label}</p>
      <p className="text-2xl font-bold tabular-nums text-ink">{value}</p>
      <p className="mt-0.5 text-xs font-semibold" style={{ color: TOM[linha.tom] }}>
        {linha.texto}
      </p>
    </div>
  );
}
