"use client";

import { useOptimistic, useState, useTransition } from "react";
import { setSessionSettled } from "./actions";
import { settledSummary } from "@/lib/particulares-pure";

export type ChecklistSession = { id: string; label: string; auto: boolean; settled: boolean; semCheckout?: boolean };

/** Sessões realizadas do mês, com caixa de baixa. Marcação otimista; desfaz e avisa se o servidor recusar. */
export function SessionChecklist({ sessions, perMonth }: { sessions: ChecklistSession[]; perMonth: number | null }) {
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [view, toggle] = useOptimistic(sessions, (cur, id: string) =>
    cur.map((s) => (s.id === id ? { ...s, settled: !s.settled } : s)),
  );

  if (sessions.length === 0) return <p className="text-xs text-ink-soft">Nenhuma sessão neste mês até agora.</p>;

  function onToggle(s: ChecklistSession) {
    setError(null);
    startTransition(async () => {
      toggle(s.id);
      const res = await setSessionSettled(s.id, !s.settled);
      if (!res.success) setError(res.error);
    });
  }

  return (
    <details className="md:col-span-3">
      <summary className="cursor-pointer text-sm font-semibold">
        {settledSummary(view.filter((s) => s.settled).length, view.length, perMonth)}
      </summary>
      <ul className="m-0 mt-2 flex list-none flex-col p-0">
        {view.map((s) => (
          <li key={s.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
              <input type="checkbox" className="size-5" checked={s.settled} onChange={() => onToggle(s)} />
              <span className="flex-1">{s.label}</span>
              <span className="text-xs text-ink-soft">{s.semCheckout && !s.settled ? "Sem check-out: marque se compareceu" : s.auto ? "Automática" : "Manual"}</span>
            </label>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-xs" style={{ color: "var(--status-falta)" }}>
          {error}
        </p>
      )}
    </details>
  );
}
