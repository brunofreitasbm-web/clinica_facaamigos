"use client";

import { useId, useRef, useState, useTransition } from "react";
import { savePlanEntry } from "./actions";

const format = (value: number | null) =>
  value === null ? "" : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);

/** Número do mês que nenhum sistema fornece. Salva ao sair do campo ou com Enter. */
export function EntryField({
  entryKey,
  month,
  label,
  unit,
  value,
}: {
  entryKey: string;
  month: string;
  label: string;
  unit: "R$" | "%";
  value: number | null;
}) {
  const id = useId();
  const [text, setText] = useState(format(value));
  const saved = useRef(format(value));
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    const typed = text.trim();
    if (pending || typed === saved.current) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await savePlanEntry(entryKey, month, typed);
        if (result.success) {
          saved.current = typed;
          setDone(true);
        } else setError(result.error);
      } catch {
        setError("Sem conexão. Tente de novo.");
      }
    });
  }

  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label htmlFor={id} className="text-xs font-semibold text-ink-soft">
        {label} ({unit})
      </label>
      <input
        id={id}
        className="input tabular-figure"
        inputMode="decimal"
        autoComplete="off"
        placeholder={unit === "%" ? "Ex.: 2,5" : "Ex.: 1.000"}
        value={text}
        readOnly={pending}
        aria-invalid={error !== null}
        aria-describedby={`${id}-status`}
        onChange={(e) => {
          setText(e.target.value);
          setDone(false);
          setError(null);
        }}
        onBlur={save}
      />
      <p
        id={`${id}-status`}
        aria-live="polite"
        className={`m-0 min-h-[18px] text-xs ${error ? "font-semibold text-status-negative-text" : "text-ink-soft"}`}
      >
        {pending ? "Salvando…" : (error ?? (done ? "Salvo" : ""))}
      </p>
    </form>
  );
}
