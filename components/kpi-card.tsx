import type { ReactNode } from "react";
import type { KpiComparison, KpiTone } from "@/lib/kpi-variation";

const TONE_CLASS: Record<KpiTone, string> = {
  positive: "text-status-positive-text",
  negative: "text-status-negative-text",
  neutral: "text-ink-soft",
};

/**
 * Linha de comparativo do KPI (regra 1 do AGENTS.md): seta + % + referência.
 * O sentido vem da seta e do texto; a cor só reforça. Sem base, diz isso em vez
 * de esconder a linha.
 */
export function KpiComparisonLine({ comparison, className = "" }: { comparison: KpiComparison; className?: string }) {
  return (
    <p className={`m-0 text-xs font-semibold ${TONE_CLASS[comparison.tone]} ${className}`}>
      <span aria-hidden="true">{comparison.text}</span>
      <span className="sr-only">{comparison.srText}</span>
    </p>
  );
}

const VALUE_SIZE = {
  md: "text-xl font-extrabold",
  lg: "text-3xl font-extrabold",
} as const;

/**
 * KPI padrão dos quadros do gestor, faturamento e financeiro: rótulo, valor e,
 * obrigatoriamente, o comparativo. `comparison` é requerido de propósito: número
 * solto não é KPI. Server Component (sem estado); o menu "•••" e afins ficam em
 * `action`.
 */
export function KpiCard({
  label,
  value,
  caption,
  comparison,
  icon,
  action,
  size = "lg",
  variant = "kicker",
  valueClassName = "",
  shellClassName,
  className = "",
}: {
  label: ReactNode;
  value: ReactNode;
  /** Uma linha de contexto sob o valor ("de 40 agendadas"). */
  caption?: ReactNode;
  comparison: KpiComparison;
  icon?: ReactNode;
  action?: ReactNode;
  size?: keyof typeof VALUE_SIZE;
  /** "kicker": rótulo em caixa alta (home de faturamento/financeiro). "plain": caixa de BI do gestor. */
  variant?: "kicker" | "plain";
  valueClassName?: string;
  /** Troca a caixa padrão (borda, fundo, sombra), p.ex. para destacar um alerta. */
  shellClassName?: string;
  className?: string;
}) {
  const shell = shellClassName ?? (variant === "kicker" ? "card" : "rounded-xl border border-neutral-200 bg-white p-5 shadow-xs");
  const labelClass = variant === "kicker" ? "card-kicker" : "text-xs font-medium text-ink-soft";
  return (
    <div className={`${shell} flex flex-col gap-1.5 ${className}`}>
      <div className="flex items-start justify-between gap-2">
        <span className={`${labelClass} flex items-center gap-1.5`}>
          {icon}
          {label}
        </span>
        {action}
      </div>
      <span className={`tabular-figure ${VALUE_SIZE[size]} text-ink ${valueClassName}`}>{value}</span>
      {caption && <span className="text-xs text-ink-soft">{caption}</span>}
      <KpiComparisonLine comparison={comparison} className="mt-auto pt-1" />
    </div>
  );
}
