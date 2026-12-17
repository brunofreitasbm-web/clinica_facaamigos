"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { EmitReportButton } from "@/components/playground/emit-report-button";
import { formatDevolutivaWhen, reportDueTitle } from "@/lib/playground/report-due-pure";

type Item = { patientId: string; patientName: string; startsAt: string; seriesId: string };

const DISMISS_KEY = "report-due-dismissed";

/**
 * Aviso do avaliador e da supervisão: devolutiva agendada e relatório ainda não emitido.
 * Cada linha traz o botão de emitir, sem trocar de tela.
 */
export function ReportDueNotice({ items }: { items: Item[] }) {
  const [open, setOpen] = useState(false);
  const signature = items.map((i) => i.patientId).join(",");

  // Fechar vale só para esta sessão do navegador; volta no próximo login até emitir.
  useEffect(() => {
    setOpen(sessionStorage.getItem(DISMISS_KEY) !== signature);
  }, [signature]);

  if (!open || items.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-24 z-40 mx-auto max-w-md rounded-2xl border p-4 shadow-lg md:bottom-4 md:left-4 md:right-auto md:mx-0"
      style={{ background: "var(--color-surface)", borderColor: "var(--color-divider)" }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-ink">{reportDueTitle(items.length)}</p>
        <button
          type="button"
          onClick={() => {
            sessionStorage.setItem(DISMISS_KEY, signature);
            setOpen(false);
          }}
          aria-label="Fechar aviso"
          className="btn btn-secondary min-h-[44px] min-w-[44px] shrink-0"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <ul className="m-0 mt-2 flex max-h-56 list-none flex-col gap-2 overflow-y-auto p-0">
        {items.map((i) => (
          <li key={i.patientId} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink">{i.patientName}</p>
              <p className="text-xs text-ink-faint">Devolutiva {formatDevolutivaWhen(i.startsAt)}</p>
            </div>
            <EmitReportButton seriesId={i.seriesId} patientName={i.patientName} />
          </li>
        ))}
      </ul>
    </div>
  );
}
