"use client";

import { useState, useTransition } from "react";
import { X } from "lucide-react";
import { requestAuthorizationRenewal } from "@/app/recepcao/pacientes/pendencias/authorization-renewal-actions";
import { suggestedRenewalPeriod, validateRenewalPeriod } from "@/app/recepcao/pacientes/pendencias/authorization-renewal-pure";

const inputClass =
  "h-11 w-full rounded-md border border-paper-line-strong bg-paper-surface px-3 text-[15px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]";

/**
 * Renovar uma terapia: confere sessões e vigência (sugeridas a partir da guia anterior) e grava a guia nova
 * como "pendente". Em seguida a tela abre o formulário do robô para mandar ao plano.
 */
export function RenewDialog({
  patientName,
  therapy,
  from,
  onClose,
  onDone,
}: {
  patientName: string;
  therapy: string;
  from: { id: string; sessionsAuthorized: number; validFrom: string; validTo: string };
  onClose: () => void;
  onDone: (newAuthorizationId: string) => void;
}) {
  const suggested = suggestedRenewalPeriod(from.validFrom, from.validTo);
  const [form, setForm] = useState({ sessions: String(from.sessionsAuthorized), validFrom: suggested.validFrom, validTo: suggested.validTo });
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const submit = () => {
    const input = { sessions: Number(form.sessions), validFrom: form.validFrom, validTo: form.validTo };
    const invalid = validateRenewalPeriod(input);
    if (invalid) return setError(invalid);
    setError(null);
    startTransition(async () => {
      const res = await requestAuthorizationRenewal(from.id, input);
      if (!res.success) return setError(res.error);
      onDone(res.authorizationId);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => e.target === e.currentTarget && !isPending && onClose()}
      onKeyDown={(e) => e.key === "Escape" && !isPending && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label="Renovar guia" className="w-full max-w-xl rounded-lg bg-paper-surface p-6 shadow-lg">
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-paper-line pb-3">
          <div>
            <p className="m-0 text-sm font-semibold text-ink-soft">
              {patientName} · {therapy}
            </p>
            <h3 className="m-0 text-lg font-bold text-ink">Renovar guia</h3>
          </div>
          <button type="button" onClick={onClose} disabled={isPending} aria-label="Fechar" className="text-ink-soft hover:text-ink">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Sessões
            <input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={form.sessions}
              onChange={(e) => setForm((f) => ({ ...f, sessions: e.target.value }))}
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Vigência: início
            <input type="date" value={form.validFrom} onChange={(e) => setForm((f) => ({ ...f, validFrom: e.target.value }))} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Vigência: fim
            <input type="date" value={form.validTo} onChange={(e) => setForm((f) => ({ ...f, validTo: e.target.value }))} className={inputClass} />
          </label>
        </div>

        {error && (
          <p role="alert" className="m-0 mt-3 text-sm font-semibold text-status-negative-text">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onClose} disabled={isPending} className="btn btn-secondary">
            Cancelar
          </button>
          <button type="button" onClick={submit} disabled={isPending} className="btn btn-primary">
            {isPending ? "Salvando…" : "Continuar para o robô"}
          </button>
        </div>
      </div>
    </div>
  );
}
