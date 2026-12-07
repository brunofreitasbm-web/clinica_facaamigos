"use client";

import { useState, useTransition } from "react";
import { TodayAgendaLinkGuide } from "../../today-agenda-link-guide";
import type { RunAction } from "../../use-session-row-actions";

/** "Vincular guia" na própria pendência, para sessão de qualquer dia. */
export function LinkGuideButton({ appointmentId, patientId }: { appointmentId: string; patientId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [isPending, startTransition] = useTransition();

  const runAction: RunAction = (action) => {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.success) setDone(true);
      else setError(result.error);
    });
  };

  if (done) return <span className="text-[13px] font-medium text-status-positive-text">✓ Guia vinculada</span>;

  return (
    <div className="flex flex-col items-end gap-1">
      <TodayAgendaLinkGuide
        session={{ id: appointmentId, patientId, authorizationId: null, isEvaluation: false, isProvisional: true, status: "realizada" }}
        isPending={isPending}
        runAction={runAction}
      />
      {error && <p className="text-[13px] text-status-negative-text">{error}</p>}
    </div>
  );
}
