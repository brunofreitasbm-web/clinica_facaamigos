"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

export function PlanMonthPicker({ month, options }: { month: string; options: { value: string; label: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <span aria-live="polite" className="text-xs text-ink-soft">
        {pending ? "Carregando…" : ""}
      </span>
      <select
        className="input"
        aria-label="Mês do painel"
        value={month}
        disabled={pending}
        onChange={(e) => startTransition(() => router.push(`/gestor/plano?mes=${e.target.value}`))}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
