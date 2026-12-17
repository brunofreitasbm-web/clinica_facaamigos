"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Trees } from "lucide-react";
import { useToast } from "@/components/toast-provider";
import { markNaturalisticEligibleAction } from "./naturalistic-eligibility-actions";

type Props = {
  patientId: string;
  patientName: string;
  /** "Marcado em 17/12 por Fulana" quando já está marcado. */
  markedLabel: string | null;
};

/** Na anamnese: o avaliador libera a criança para a Supervisão agendar o ambiente naturalístico. */
export function NaturalisticEligibilityButton({ patientId, patientName, markedLabel }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [marked, setMarked] = useState(markedLabel !== null);

  function handleMark() {
    if (isPending || marked) return;
    setMarked(true);
    startTransition(async () => {
      const res = await markNaturalisticEligibleAction(patientId);
      if (!res.success) {
        setMarked(false);
        toast(res.error, "error");
        return;
      }
      toast("Pronto. A Supervisão já pode agendar a avaliação em ambiente naturalístico.", "success");
      router.refresh();
    });
  }

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
      style={{ background: "var(--color-surface)", borderColor: "var(--color-divider)" }}
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">Avaliação em ambiente naturalístico</p>
        <p className="text-xs text-ink-faint">
          {marked
            ? (markedLabel ?? "Cabível. A Supervisão já pode agendar.")
            : "É cabível para esta criança? Só com este OK ela aparece para a Supervisão agendar."}
        </p>
      </div>
      {marked ? (
        <span className="tag-status st-realizada inline-flex items-center gap-1.5 text-xs font-semibold">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
          Cabível
        </span>
      ) : (
        <button
          type="button"
          onClick={handleMark}
          disabled={isPending}
          aria-label={`Marcar ambiente naturalístico como cabível para ${patientName}`}
          className="btn btn-secondary min-h-[44px] shrink-0 gap-2 text-sm disabled:opacity-60"
        >
          <Trees className="h-4 w-4 shrink-0" aria-hidden />
          Ambiente Naturalístico
        </button>
      )}
    </div>
  );
}
