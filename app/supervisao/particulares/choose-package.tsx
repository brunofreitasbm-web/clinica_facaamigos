"use client";

import { useState, useTransition } from "react";
import { createContract } from "../contratos/actions";
import type { CatalogPlan } from "@/lib/particular-plans-pure";

export function ChoosePackage({ patientId, plans }: { patientId: string; plans: CatalogPlan[] }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!open) {
    return (
      <button type="button" className="btn btn-primary min-h-11 text-xs" onClick={() => setOpen(true)}>
        Escolher pacote
      </button>
    );
  }

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      action={(formData) => {
        setError(null);
        startTransition(async () => {
          const result = await createContract(formData);
          if (!result.success) setError(result.error);
        });
      }}
    >
      <input type="hidden" name="patientId" value={patientId} />
      <input type="hidden" name="planType" value="particular" />
      <label className="text-xs text-ink-soft">
        Pacote
        <select name="packageCode" required defaultValue="" className="input mt-1">
          <option value="" disabled>
            Escolha o que foi fechado
          </option>
          {plans.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name} · {p.sessions} sessões · {p.price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs text-ink-soft">
        Vence dia
        <input name="paymentDay" type="number" min={1} max={31} defaultValue={10} required className="input mt-1 w-20" />
      </label>
      <button type="submit" disabled={isPending} className="btn btn-primary min-h-11 text-xs">
        {isPending ? "Salvando…" : "Confirmar"}
      </button>
      <button type="button" className="btn btn-ghost text-xs" onClick={() => setOpen(false)}>
        Cancelar
      </button>
      {error && (
        <p role="alert" className="w-full text-xs text-status-negative-text">
          {error}
        </p>
      )}
    </form>
  );
}
