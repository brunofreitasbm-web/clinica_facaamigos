"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { useToast } from "@/components/toast-provider";
import { completePatientEvaluationsAction } from "./avaliacao-conclusao-actions";

type Props = {
  patientId: string;
  patientName: string;
  alreadyCompleted?: boolean;
  statusLabel?: string | null;
  variant?: "row" | "banner";
};

export function CompleteEvaluationsButton({
  patientId,
  patientName,
  alreadyCompleted = false,
  statusLabel = null,
  variant = "row",
}: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [doneLabel, setDoneLabel] = useState<string | null>(alreadyCompleted ? (statusLabel ?? "Avaliações concluídas") : null);

  function handleComplete() {
    if (isPending || doneLabel) return;
    startTransition(async () => {
      const res = await completePatientEvaluationsAction(patientId);
      if (!res.success) {
        toast(res.error, "error");
        return;
      }
      const nextLabel =
        res.offerStatus === "sent" || res.offerStatus === "duplicate"
          ? "Devolutiva enviada no WhatsApp"
          : res.offerStatus === "already_evaluated"
            ? "Devolutiva agendada"
            : "OK salvo · agendar manualmente";
      setDoneLabel(nextLabel);
      toast(res.message, res.offerStatus === "sent" || res.offerStatus === "duplicate" || res.offerStatus === "already_evaluated" ? "success" : "info");
      router.refresh();
    });
  }

  if (doneLabel) {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
        style={{ background: "var(--status-realizada-bg, #ecfdf5)", color: "var(--status-realizada, #047857)" }}
      >
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {doneLabel}
      </span>
    );
  }

  if (variant === "banner") {
    return (
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
        style={{ background: "var(--color-surface)", borderColor: "var(--color-divider)" }}
      >
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">Término das avaliações</p>
          <p className="text-xs text-ink-faint">
            Ao dar OK, a família recebe automaticamente o WhatsApp com 2 opções de data (a partir de 6 dias) para a devolutiva.
          </p>
        </div>
        <button
          type="button"
          onClick={handleComplete}
          disabled={isPending}
          aria-label={`Finalizar avaliações de ${patientName}`}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white transition-opacity disabled:opacity-60"
          style={{ background: "var(--color-accent)" }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
          {isPending ? "Enviando WhatsApp..." : "Dar OK nas avaliações"}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={handleComplete}
      disabled={isPending}
      aria-label={`Finalizar avaliações de ${patientName}`}
      className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-opacity disabled:opacity-60"
      style={{ background: "var(--color-accent)" }}
    >
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {isPending ? "Enviando..." : "Finalizar avaliações"}
    </button>
  );
}
