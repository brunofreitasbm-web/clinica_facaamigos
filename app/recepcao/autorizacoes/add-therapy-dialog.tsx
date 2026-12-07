"use client";

import { useState, useTransition } from "react";
import { X } from "lucide-react";
import { suggestedReferenceMonth } from "@/lib/portal-robot-pure";
import { validateRenewalPeriod } from "@/app/recepcao/pacientes/pendencias/authorization-renewal-pure";
import { requestNewTherapy } from "./actions";

const inputClass =
  "h-11 w-full rounded-md border border-paper-line-strong bg-paper-surface px-3 text-[15px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]";

const OTHER = "__outro__";

/** Mês de referência (a partir do dia 15 vale o seguinte) → do dia 1 ao último dia. */
function referencePeriod(): { validFrom: string; validTo: string } {
  const ym = suggestedReferenceMonth(new Date());
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { validFrom: `${ym}-01`, validTo: `${ym}-${String(last).padStart(2, "0")}` };
}

/**
 * Terapia que o paciente vai começar: escolhe a terapia (tabela do plano) ou digita o código, sessões e
 * vigência. Grava o pedido e a tela abre o formulário do robô, que já traz essa terapia.
 */
export function AddTherapyDialog({
  patientId,
  patientName,
  therapyNames,
  takenCodes,
  onClose,
  onDone,
}: {
  patientId: string;
  patientName: string;
  therapyNames: Record<string, string>;
  /** Terapias que o paciente já tem (guia ativa, vencida ou pedida): ficam fora da lista. */
  takenCodes: string[];
  onClose: () => void;
  onDone: (authorizationId: string) => void;
}) {
  const options = Object.entries(therapyNames)
    .filter(([code]) => !takenCodes.includes(code))
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const period = referencePeriod();
  const [choice, setChoice] = useState(options[0]?.[0] ?? OTHER);
  const [otherCode, setOtherCode] = useState("");
  const [form, setForm] = useState({ sessions: "8", ...period });
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const submit = () => {
    const procedureCode = choice === OTHER ? otherCode : choice;
    const input = { procedureCode, sessions: Number(form.sessions), validFrom: form.validFrom, validTo: form.validTo };
    const invalid = validateRenewalPeriod(input);
    if (invalid) return setError(invalid);
    setError(null);
    startTransition(async () => {
      const res = await requestNewTherapy(patientId, input);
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
      <div role="dialog" aria-modal="true" aria-label="Adicionar terapia" className="w-full max-w-xl rounded-lg bg-paper-surface p-6 shadow-lg">
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-paper-line pb-3">
          <div>
            <p className="m-0 text-sm font-semibold text-ink-soft">{patientName}</p>
            <h3 className="m-0 text-lg font-bold text-ink">Adicionar terapia ao pedido</h3>
          </div>
          <button type="button" onClick={onClose} disabled={isPending} aria-label="Fechar" className="text-ink-soft hover:text-ink">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Terapia
            <select value={choice} onChange={(e) => setChoice(e.target.value)} className={inputClass}>
              {options.map(([code, name]) => (
                <option key={code} value={code}>
                  {name} ({code})
                </option>
              ))}
              <option value={OTHER}>Outra (digitar o código do plano)</option>
            </select>
          </label>
          {choice === OTHER && (
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              Código da terapia no plano
              <input
                inputMode="numeric"
                value={otherCode}
                onChange={(e) => setOtherCode(e.target.value)}
                placeholder="Ex.: 80011185"
                className={inputClass}
              />
            </label>
          )}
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
