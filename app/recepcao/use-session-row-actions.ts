import { useState, useTransition } from "react";
import { checkIn, markMissedOrCancelled } from "./agenda/session-actions";
import { getCheckinCoupon } from "./agenda/coupon-actions";
import { printCoupon } from "@/lib/print-coupon";
import type { TodaySession } from "./today-agenda-types";

export type RunAction = (
  action: () => Promise<{ success: true; warning?: string } | { success: false; error: string }>,
) => void;

export function useSessionRowActions(session: TodaySession) {
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const runAction: RunAction = (action) => {
    setError(null);
    setWarning(null);
    startTransition(async () => {
      const result = await action();
      if (!result.success) setError(result.error);
      else if (result.warning) setWarning(result.warning);
    });
  };

  // Não usa runAction: precisa do `coupon` que checkIn() devolve, um campo a
  // mais do que o tipo estreito de runAction carrega.
  function handleCheckIn() {
    setError(null);
    setWarning(null);
    startTransition(async () => {
      const result = await checkIn(session.id);
      if (!result.success) {
        setError(result.error);
        return;
      }
      if (result.warning) setWarning(result.warning);
      if (result.coupon) printCoupon(result.coupon);
    });
  }

  function handleChegadaConfirmed(result: { warning?: string; coupon?: unknown }) {
    setWarning(result.warning ?? null);
  }

  function handleReprintCoupon() {
    setError(null);
    startTransition(async () => {
      const result = await getCheckinCoupon(session.patientId);
      if (!result.success) {
        setError(result.error);
        return;
      }
      printCoupon(result.coupon);
    });
  }

  function submitFalta(formData: FormData, onSuccess: () => void) {
    return new Promise<Awaited<ReturnType<typeof markMissedOrCancelled>>>((resolve) => {
      setError(null);
      startTransition(async () => {
        const result = await markMissedOrCancelled(session.id, formData);
        if (result.success) onSuccess();
        resolve(result);
      });
    });
  }

  return { error, warning, isPending, runAction, handleCheckIn, handleChegadaConfirmed, handleReprintCoupon, submitFalta };
}
